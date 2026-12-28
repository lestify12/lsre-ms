import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as pair } from "@/app/api/calls/pair/route";
import { GET as me } from "@/app/api/calls/me/route";
import { POST as match } from "@/app/api/calls/sms/match/route";
import { POST as upload } from "@/app/api/calls/sms/route";
import { getDb } from "@/lib/db";
import { createPairingCode } from "@/lib/services/calls";
import { createLead } from "@/lib/services/leads";
import { listSmsThreads, purgeOldSms, smsMessagesFor, summarizePendingThreads } from "@/lib/services/sms";
import { userByEmail } from "./helpers";

const db = getDb();
const BASE = "http://crm.test";
const hash = (last9: string) => createHash("sha256").update(last9).digest("hex");

function post(path: string, body: unknown, token?: string) {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

async function pairPhone(email: string) {
  const user = await userByEmail(email);
  const { code } = await createPairingCode(await userByEmail("admin@lsre.example"), user.id);
  const body = (await (await pair(post("/api/calls/pair", { code, deviceName: "Pixel 9" }))).json()) as { token: string };
  return { user, token: body.token };
}

function reply(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("text messages from the LSRE Calls app", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("keeps only clients' messages, summarises the thread with flags, and shows it to the right people", async () => {
    const { user: alex, token } = await pairPhone("agent.alex@lsre.example");
    const leadId = await createLead(alex, {
      newContact: { kind: "individual", fullName: "Texting Client", primaryPhone: "+971 50 000 6611" },
      leadType: "secondary_buyer",
      source: "website",
      propertyTypes: [],
      communityIds: [],
    });

    // The phone asks with hashes only; a number the CRM doesn't know is not a client.
    const res = await match(post("/api/calls/sms/match", { hashes: [hash("500006611"), hash("509999123")] }, token));
    expect(await res.json()).toEqual({ clients: [hash("500006611")] });
    expect((await match(post("/api/calls/sms/match", { hashes: ["not-a-hash"] }, token))).status).toBe(400);
    expect((await match(post("/api/calls/sms/match", { hashes: [] }))).status).toBe(401);

    const old = new Date(Date.now() - 6 * 3_600_000).toISOString();
    const messages = [
      { id: "m1", phone: "050 000 6611", direction: "outbound", body: "Hello! The 2-bed is 1.45M.", sentAt: new Date(Date.now() - 7 * 3_600_000).toISOString() },
      { id: "m2", phone: "+971500006611", direction: "inbound", body: "Can I pay the booking to your own account?", sentAt: old },
      // Not clients: these are dropped.
      { id: "m3", phone: "+971509999123", direction: "inbound", body: "Your OTP is 1234", sentAt: old },
      { id: "m4", phone: "ADCB", direction: "inbound", body: "Card used", sentAt: old },
    ];
    const sent = await upload(post("/api/calls/sms", { messages }, token));
    expect(await sent.json()).toEqual({ stored: 2, skipped: 2 });
    // Sent again after a lost connection: nothing is stored twice.
    expect(await (await upload(post("/api/calls/sms", { messages }, token))).json()).toEqual({ stored: 0, skipped: 4 });
    expect(await db.selectFrom("smsMessages").select("id").where("body", "like", "%OTP%").executeTakeFirst()).toBeUndefined();

    const [thread] = await listSmsThreads(alex, { leadId });
    expect(thread).toMatchObject({ clientName: "Texting Client", messageCount: 2, waiting: true, summary: null, lastText: "Can I pay the booking to your own account?" });

    // The phone says whether it may read texts.
    await me(new Request(`${BASE}/api/calls/me?health=ok&sms=on`, { headers: { Authorization: `Bearer ${token}` } }));
    expect((await db.selectFrom("callDevices").select("smsAccess").where("userId", "=", alex.id).orderBy("createdAt", "desc").executeTakeFirstOrThrow()).smsAccess).toBe(true);

    // Summarised once the messages have settled.
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    const prompts: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      prompts.push(String(init.body));
      return reply({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Wants a 2-bed at about AED 1.45M.",
                flags: [
                  { kind: "payment", note: "The client offers to pay the booking to the agent's own account." },
                  { kind: "made_up", note: "ignored" },
                ],
              }),
            },
          },
        ],
      });
    });
    await db.updateTable("smsThreads").set({ aiDueAt: new Date(Date.now() - 1000) }).where("id", "=", thread.id).execute();
    expect(await summarizePendingThreads()).toEqual({ done: 1, failed: 0 });
    expect(prompts[0]).toContain("Client: Can I pay the booking");
    const [done] = await listSmsThreads(alex, { leadId });
    expect(done.summary).toBe("Wants a 2-bed at about AED 1.45M.");
    expect(done.flags).toEqual([{ kind: "payment", note: "The client offers to pay the booking to the agent's own account." }]);
    expect((await listSmsThreads(alex, { flagged: true })).map((t) => t.id)).toContain(thread.id);

    // Same people as for calls: the agent, their team's manager, management; not another agent or another team's manager.
    expect(await smsMessagesFor(alex, thread.id)).toHaveLength(2);
    expect(await smsMessagesFor(await userByEmail("marina.manager@lsre.example"), thread.id)).toHaveLength(2);
    expect(await smsMessagesFor(await userByEmail("ceo@lsre.example"), thread.id)).toHaveLength(2);
    expect(await smsMessagesFor(await userByEmail("agent.noura@lsre.example"), thread.id)).toBeNull();
    expect(await smsMessagesFor(await userByEmail("downtown.manager@lsre.example"), thread.id)).toBeNull();
    expect(await listSmsThreads(await userByEmail("agent.priya@lsre.example"), { leadId })).toEqual([]);

    // Deleted after the keep date, with the thread once it is empty.
    await db.updateTable("smsMessages").set({ deleteAfter: "2020-01-01" }).where("threadId", "=", thread.id).execute();
    expect(await purgeOldSms()).toBeGreaterThanOrEqual(2);
    expect(await db.selectFrom("smsThreads").select("id").where("id", "=", thread.id).executeTakeFirst()).toBeUndefined();
  });
});
