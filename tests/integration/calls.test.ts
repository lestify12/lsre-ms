import { describe, expect, it, vi } from "vitest";

// Route handlers hand the call summary to after(); outside a request, run it straight away.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void Promise.resolve().then(fn) }));
import { POST as pair } from "@/app/api/calls/pair/route";
import { POST as unlock } from "@/app/api/calls/unlock/route";
import { GET as me } from "@/app/api/calls/me/route";
import { POST as report } from "@/app/api/calls/recordings/route";
import { PUT as uploadFile } from "@/app/api/calls/recordings/[id]/file/route";
import { POST as complete } from "@/app/api/calls/recordings/[id]/complete/route";
import { getDb } from "@/lib/db";
import { createPairingCode, createUnlockCode, deleteCall, listCalls, listDevices, renameDevice, purgeOldCalls, recordingForPlayback, revokeDevice } from "@/lib/services/calls";
import { createLead } from "@/lib/services/leads";
import { getObject } from "@/lib/storage";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();
const BASE = "http://crm.test";

function post(path: string, body: unknown, token?: string) {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

async function pairPhone(email: string) {
  const user = await userByEmail(email);
  const { code } = await createPairingCode(await userByEmail("admin@lsre.example"), user.id);
  const res = await pair(post("/api/calls/pair", { code: code.toLowerCase(), deviceName: "Galaxy S24" }));
  expect(res.status).toBe(200);
  const body = (await res.json()) as { token: string; userName: string };
  return { user, token: body.token };
}

describe("phone calls from the LSRE Calls app", () => {
  it("only admins set phones up: pairing, unlocking settings and unpairing", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    expect(await errorCode(createPairingCode(alex, alex.id))).toBe("forbidden");
    const { code } = await createPairingCode(admin, alex.id);
    const first = await pair(post("/api/calls/pair", { code, deviceName: "Phone" }));
    expect(first.status).toBe(200);
    const { token, userName } = (await first.json()) as { token: string; userName: string };
    expect(userName).toBe(alex.fullName);
    const again = await pair(post("/api/calls/pair", { code, deviceName: "Phone" }));
    expect(again.status).toBe(400);

    const meAt = (q: string, t = token) => me(new Request(`${BASE}/api/calls/me${q}`, { headers: { Authorization: `Bearer ${t}` } }));
    expect((await meAt("?health=no_access")).status).toBe(200);
    expect((await meAt("", "not-a-real-token-at-all")).status).toBe(401);
    const device = await db.selectFrom("callDevices").select(["id", "health"]).where("userId", "=", alex.id).orderBy("createdAt", "desc").executeTakeFirstOrThrow();
    expect(device.health).toBe("no_access");

    // Unlock codes: admin only, one phone, once.
    expect(await errorCode(createUnlockCode(alex, device.id))).toBe("forbidden");
    const { code: unlockCode } = await createUnlockCode(admin, device.id);
    expect((await pair(post("/api/calls/pair", { code: unlockCode, deviceName: "Other" }))).status).toBe(400);
    expect((await unlock(post("/api/calls/unlock", { code: "WRONG-CODE" }, token))).status).toBe(400);
    expect((await unlock(post("/api/calls/unlock", { code: unlockCode }, token))).status).toBe(200);
    expect((await unlock(post("/api/calls/unlock", { code: unlockCode }, token))).status).toBe(400);

    expect(await errorCode(renameDevice(alex, device.id, "Phone 1"))).toBe("forbidden");
    await renameDevice(admin, device.id, " Phone 1 ");
    expect((await listDevices(admin)).find((d) => d.id === device.id)).toMatchObject({ label: "Phone 1", userName: alex.fullName });
    expect(await errorCode(revokeDevice(alex, device.id))).toBe("forbidden");
    await revokeDevice(admin, device.id);
    expect((await meAt("")).status).toBe(401);
  });

  it("files a recorded call on the client's lead; agent, their manager and management can listen", async () => {
    const { user: alex, token } = await pairPhone("agent.alex@lsre.example");
    const leadId = await createLead(alex, {
      newContact: { kind: "individual", fullName: "Caller Known Client", primaryPhone: "+971 50 000 7711" },
      leadType: "secondary_buyer",
      source: "website",
      propertyTypes: [],
      communityIds: [],
    });

    const call = { callId: "log-501", phone: "050 000 7711", direction: "outbound", startedAt: "2026-12-20T10:00:00+04:00", durationSec: 185, hasRecording: true, mimeType: "audio/mp4", sizeBytes: 11 };
    const res = await report(post("/api/calls/recordings", call, token));
    expect(res.status).toBe(200);
    const started = (await res.json()) as { id: string; status: string; upload: { url: string; method: string } };
    expect(started.status).toBe("upload");
    expect(started.upload.url).toBe(`${BASE}/api/calls/recordings/${started.id}/file`);

    // Not on a lead until the file has arrived.
    expect((await complete(post(`/api/calls/recordings/${started.id}/complete`, {}, token), ctx(started.id))).status).toBe(409);
    const put = await uploadFile(
      new Request(started.upload.url, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "audio/mp4" }, body: "fake-audio!" }),
      ctx(started.id),
    );
    expect(put.status).toBe(200);
    expect((await complete(post(`/api/calls/recordings/${started.id}/complete`, {}, token), ctx(started.id))).status).toBe(200);

    // A retry of the same call is not filed twice.
    const retry = (await (await report(post("/api/calls/recordings", call, token))).json()) as { id: string; status: string };
    expect(retry).toMatchObject({ id: started.id, status: "done" });

    const rec = await db.selectFrom("callRecordings").selectAll().where("id", "=", started.id).executeTakeFirstOrThrow();
    expect(rec).toMatchObject({ leadId, status: "stored", phone: "+971500007711", durationSec: 185 });
    const activity = await db.selectFrom("activities").select(["type", "subject", "userId"]).where("id", "=", rec.activityId!).executeTakeFirstOrThrow();
    expect(activity).toMatchObject({ type: "call", subject: "Outgoing call · 3m 5s", userId: alex.id });
    const { lastActivityAt } = await db.selectFrom("leads").select("lastActivityAt").where("id", "=", leadId).executeTakeFirstOrThrow();
    expect(new Date(lastActivityAt!).toISOString()).toBe("2026-12-20T06:00:00.000Z");

    const file = await recordingForPlayback(alex, rec.id);
    expect((await getObject(file.key, { encrypted: false })).toString()).toBe("fake-audio!");
    await recordingForPlayback(await userByEmail("marina.manager@lsre.example"), rec.id);
    await recordingForPlayback(await userByEmail("ceo@lsre.example"), rec.id);
    expect(await errorCode(recordingForPlayback(await userByEmail("agent.noura@lsre.example"), rec.id))).toBe("forbidden");
    expect(await errorCode(recordingForPlayback(await userByEmail("downtown.manager@lsre.example"), rec.id))).toBe("forbidden");

    const onLead = await listCalls(await userByEmail("agent.noura@lsre.example"), { leadId });
    expect(onLead).toHaveLength(1);
    expect(onLead[0].canHear).toBe(false);
    expect((await listCalls(alex)).some((c) => c.id === rec.id && c.canHear)).toBe(true);
    expect((await listCalls(await userByEmail("agent.priya@lsre.example"))).some((c) => c.id === rec.id)).toBe(false);

    // Only admins delete a call; the recording and its timeline entry go with it.
    expect(await errorCode(deleteCall(await userByEmail("ceo@lsre.example"), rec.id))).toBe("forbidden");
    await deleteCall(await userByEmail("admin@lsre.example"), rec.id);
    expect(await db.selectFrom("callRecordings").select("id").where("id", "=", rec.id).execute()).toHaveLength(0);
    expect(await db.selectFrom("activities").select("id").where("id", "=", rec.activityId!).execute()).toHaveLength(0);
    expect(await errorCode(getObject(file.key, { encrypted: false }))).not.toBeNull();
  });

  it("turns an unknown number into a lead of the agent on the call, and logs calls with no recording", async () => {
    const { token, user: priya } = await pairPhone("agent.priya@lsre.example");
    const res = await report(
      post(
        "/api/calls/recordings",
        { callId: "log-777", phone: "+971 55 123 0099", direction: "inbound", startedAt: "2026-12-21T09:30:00Z", durationSec: 42, hasRecording: false },
        token,
      ),
    );
    expect(((await res.json()) as { status: string }).status).toBe("done");
    const rec = await db
      .selectFrom("callRecordings")
      .innerJoin("leads", "leads.id", "callRecordings.leadId")
      .select(["callRecordings.status", "leads.source", "leads.sourceReference", "leads.ownerUserId", "leads.awaitingDirector"])
      .where("callRecordings.deviceCallId", "=", "log-777")
      .executeTakeFirstOrThrow();
    expect(rec).toMatchObject({ status: "no_recording", source: "phone_call", sourceReference: "971551230099", ownerUserId: priya.id, awaitingDirector: false });

    // The same number calling again goes on that lead, not a new one.
    await report(
      post(
        "/api/calls/recordings",
        { callId: "log-778", phone: "0551230099", direction: "inbound", startedAt: "2026-12-21T11:30:00Z", durationSec: 5, hasRecording: false },
        token,
      ),
    );
    const leads = await db.selectFrom("leads").select("id").where("source", "=", "phone_call").where("sourceReference", "=", "971551230099").execute();
    expect(leads).toHaveLength(1);
    const calls = await db.selectFrom("callRecordings").select("leadId").where("deviceCallId", "in", ["log-777", "log-778"]).execute();
    expect(new Set(calls.map((c) => c.leadId)).size).toBe(1);
  });

  it("deletes recordings after their keep-until date", async () => {
    const { token } = await pairPhone("agent.ivan@lsre.example");
    const res = (await (
      await report(
        post(
          "/api/calls/recordings",
          { callId: "log-old", phone: "+971500007799", direction: "outbound", startedAt: "2025-12-01T09:00:00Z", durationSec: 60, hasRecording: false },
          token,
        ),
      )
    ).json()) as { id: string };
    const keep = await db.selectFrom("callRecordings").select("deleteAfter").where("id", "=", res.id).executeTakeFirstOrThrow();
    expect(new Date(keep.deleteAfter).getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);
    await db.updateTable("callRecordings").set({ deleteAfter: "2020-01-01" }).where("id", "=", res.id).execute();
    expect(await purgeOldCalls()).toBeGreaterThanOrEqual(1);
    expect(await db.selectFrom("callRecordings").select("id").where("id", "=", res.id).executeTakeFirst()).toBeUndefined();
  });
});
