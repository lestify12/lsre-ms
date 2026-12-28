import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as pair } from "@/app/api/calls/pair/route";
import { POST as sendLocation } from "@/app/api/calls/location/route";
import { getDb } from "@/lib/db";
import { createPairingCode } from "@/lib/services/calls";
import { flagPendingCalls, guardItems, markReviewed, reviewPendingChats } from "@/lib/services/guard";
import { agentDay, saveLocationSettings, viewingChecks } from "@/lib/services/location";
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

function aiReplies(content: unknown) {
  vi.stubEnv("GROQ_API_KEY", "test-groq");
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 }));
}

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

describe("guard and location", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("flags WhatsApp chats and calls, lists them for managers, and hides reviewed ones", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const lead = await db.selectFrom("leads").select(["id"]).where("ownerUserId", "=", alex.id).limit(1).executeTakeFirstOrThrow();
    const chat = await db
      .insertInto("waConversations")
      .values({ phone: "+971500004411", leadId: lead.id, lastMessageAt: new Date(), aiDueAt: new Date(Date.now() - 1000) })
      .returning("id")
      .executeTakeFirstOrThrow();
    await db
      .insertInto("waMessages")
      .values([
        { conversationId: chat.id, direction: "inbound", body: "Is the price final?", status: "received" },
        { conversationId: chat.id, direction: "outbound", body: "I can guarantee 12% returns every year.", status: "sent", sentBy: alex.id },
      ])
      .execute();
    aiReplies({ summary: "Asked about the price.", flags: [{ kind: "promise", note: "The agent guarantees 12% yearly returns." }] });
    expect((await reviewPendingChats()).done).toBeGreaterThanOrEqual(1);
    const saved = await db.selectFrom("waConversations").select(["summary", "flags", "aiDueAt"]).where("id", "=", chat.id).executeTakeFirstOrThrow();
    expect(saved).toMatchObject({ summary: "Asked about the price.", aiDueAt: null, flags: [{ kind: "promise", note: "The agent guarantees 12% yearly returns." }] });

    const device = await db.insertInto("callDevices").values({ userId: alex.id, name: "Guard phone", tokenHash: `t-${crypto.randomUUID()}` }).returning("id").executeTakeFirstOrThrow();
    const call = await db
      .insertInto("callRecordings")
      .values({
        userId: alex.id,
        deviceId: device.id,
        deviceCallId: crypto.randomUUID(),
        phone: "+971500004412",
        direction: "outbound",
        startedAt: new Date(),
        durationSec: 90,
        status: "stored",
        transcript: "Just send the deposit to my personal account, the office doesn't need to know.",
        deleteAfter: "2099-01-01",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    aiReplies({ flags: [{ kind: "private_deal", note: "The agent asks for the deposit in his own account." }] });
    // Other tests' calls may wait too: run until nothing is left.
    for (let i = 0; i < 20 && (await flagPendingCalls()).done > 0; i++);
    expect((await db.selectFrom("callRecordings").select("aiFlags").where("id", "=", call.id).executeTakeFirstOrThrow()).aiFlags).toEqual([
      { kind: "private_deal", note: "The agent asks for the deposit in his own account." },
    ]);

    // Managers see both; another team's manager doesn't; agents have no Guard page.
    const ids = (await guardItems(admin, "en")).map((i) => `${i.source}:${i.id}`);
    expect(ids).toEqual(expect.arrayContaining([`whatsapp:${chat.id}`, `call:${call.id}`]));
    expect((await guardItems(await userByEmail("marina.manager@lsre.example"), "en")).map((i) => i.id)).toContain(call.id);
    expect((await guardItems(await userByEmail("downtown.manager@lsre.example"), "en")).map((i) => i.id)).not.toContain(call.id);
    expect(await errorCode(guardItems(alex, "en"))).toBe("forbidden");

    await markReviewed(admin, "call", call.id);
    expect((await guardItems(admin, "en")).find((i) => i.id === call.id)?.reviewed).toBe(true);

    // Other tests count this month's WhatsApp messages.
    await db.deleteFrom("waMessages").where("conversationId", "=", chat.id).execute();
    await db.deleteFrom("waConversations").where("id", "=", chat.id).execute();
  });

  it("keeps phone positions only in working hours, and checks viewings against the listing's pin", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const ivan = await userByEmail("agent.ivan@lsre.example");
    const { code } = await createPairingCode(admin, ivan.id);
    const { token } = (await (await pair(post("/api/calls/pair", { code, deviceName: "Pixel 9" }))).json()) as { token: string };
    const now = new Date();
    const point = (minutesAgo: number, lat: number, lng: number, mock = false) => ({ at: new Date(now.getTime() - minutesAgo * 60_000).toISOString(), lat, lng, mock });

    // Off: nothing is kept.
    await saveLocationSettings(admin, { enabled: false, startMinute: 0, endMinute: 1440, days: ALL_DAYS });
    expect(await (await sendLocation(post("/api/calls/location", { points: [point(1, 25.08, 55.14)] }, token))).json()).toEqual({ stored: 0, dropped: 1 });
    expect(await errorCode(saveLocationSettings(ivan, { enabled: true, startMinute: 0, endMinute: 1440, days: ALL_DAYS }))).toBe("forbidden");

    await saveLocationSettings(admin, { enabled: true, startMinute: 0, endMinute: 1440, days: ALL_DAYS });
    const pin = { lat: 25.0805, lng: 55.1403 };
    const res = await sendLocation(
      post(
        "/api/calls/location",
        // At the property 40 to 20 minutes ago; 5 hours ago far away; 10 minutes ago from a fake-location app.
        { points: [point(40, pin.lat, pin.lng), point(30, pin.lat + 0.0005, pin.lng), point(20, pin.lat, pin.lng + 0.0004), point(300, 25.3, 55.5), point(10, 25.2, 55.27, true)] },
        token,
      ),
    );
    expect(await res.json()).toEqual({ stored: 5, dropped: 0 });

    const listing = await db.selectFrom("listings").select("id").limit(1).executeTakeFirstOrThrow();
    await db.updateTable("listings").set({ latitude: pin.lat, longitude: pin.lng }).where("id", "=", listing.id).execute();
    const viewing = (minutesAgo: number) => ({ type: "viewing" as const, userId: ivan.id, listingId: listing.id, dueAt: new Date(now.getTime() - minutesAgo * 60_000), subject: "Viewing" });
    const [visited, missed, unknown] = await db.insertInto("activities").values([viewing(100), viewing(300), viewing(600)]).returning("id").execute();
    const checks = await viewingChecks(admin, new Date(now.getTime() - 12 * 3_600_000), now, ivan.id);
    expect(checks.find((c) => c.activityId === visited.id)?.status).toBe("visited");
    expect(checks.find((c) => c.activityId === missed.id)).toMatchObject({ status: "not_visited" });
    expect(checks.find((c) => c.activityId === unknown.id)?.status).toBe("no_location");

    const day = await agentDay(admin, ivan.id, new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(now));
    expect(day?.points.length).toBeGreaterThanOrEqual(4);
    expect(day?.stops.length).toBeGreaterThanOrEqual(1);
    expect(await agentDay(await userByEmail("agent.alex@lsre.example"), ivan.id, "2026-01-01")).toBeNull();

    const items = await guardItems(admin, "en");
    expect(items.some((i) => i.source === "viewing" && i.id === missed.id && i.issue === "not_visited")).toBe(true);
    expect(items.some((i) => i.source === "location" && i.agentId === ivan.id && i.issue === "mock_location")).toBe(true);
    await saveLocationSettings(admin, { enabled: false, startMinute: 540, endMinute: 1140, days: [1, 2, 3, 4, 5, 6] });
  });
});
