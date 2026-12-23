import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { sealSecret } from "@/lib/push-keys";
import { assignLead } from "@/lib/services/leads";
import { saveMetaApp } from "@/lib/services/meta-leads";
import {
  deleteChat,
  deleteChatMessage,
  directorQueue,
  findPhone,
  getChat,
  handleDm,
  handleWhatsApp,
  listChats,
  normalizePhone,
  saveFunnelSettings,
  saveWhatsApp,
  sendChatTemplate,
  sendChatText,
  usagePeriod,
  waTemplates,
  waUsage,
} from "@/lib/services/social-funnel";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();
const PAGE = "910000000001";
const IG = "1784000000001";
const PHONE_ID = "1100000000001";
const WABA = "1200000000001";
const sent: { path: string; body: Record<string, unknown> }[] = [];
let wamidSeq = 0;
let pricingFields = "";

let server: Server;
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const send = (body: object, status = 200) => {
        res.statusCode = status;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(body));
      };
      const path = url.pathname;
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      if (path === "/me/messages") {
        sent.push({ path, body });
        return send({ recipient_id: "x", message_id: "m1" });
      }
      if (path === `/${PHONE_ID}` && req.method === "GET") {
        if (req.headers.authorization !== "Bearer wa-token") return send({ error: { message: "Invalid OAuth access token" } }, 401);
        return send({ display_phone_number: "+971 4 555 0000", verified_name: "Luxe Signature Real Estate" });
      }
      if (path === `/${WABA}/subscribed_apps`) return send({ success: true });
      if (path === `/${WABA}/message_templates`) {
        return send({
          data: [
            { name: "enquiry_followup", language: "en", status: "APPROVED", components: [{ type: "BODY", text: "Hello {{1}}, this is {{2}} from Luxe Signature." }] },
            { name: "draft_one", language: "en", status: "PENDING", components: [] },
            { name: "hello_world", language: "en_US", status: "APPROVED", components: [{ type: "BODY", text: "Welcome and congratulations!!" }] },
          ],
        });
      }
      if (path === `/${PHONE_ID}/messages`) {
        sent.push({ path, body });
        return send({ messages: [{ id: `wamid.out${++wamidSeq}` }] });
      }
      if (path === `/${WABA}` && req.method === "GET") {
        pricingFields = url.searchParams.get("fields") ?? "";
        return send({
          id: WABA,
          currency: "USD",
          pricing_analytics: {
            data: [
              {
                data_points: [
                  { start: 1, end: 2, volume: 3, cost: 0.12, pricing_category: "UTILITY", pricing_type: "REGULAR" },
                  { start: 2, end: 3, volume: 2, cost: 0.08, pricing_category: "UTILITY", pricing_type: "REGULAR" },
                  { start: 2, end: 3, volume: 1, cost: 0.06, pricing_category: "MARKETING", pricing_type: "REGULAR" },
                  { start: 2, end: 3, volume: 9, cost: 0, pricing_category: "SERVICE", pricing_type: "FREE_CUSTOMER_SERVICE" },
                ],
              },
            ],
          },
        });
      }
      if (/^\/\d+$/.test(path)) return send({ name: "Dm Person", first_name: "Dm", last_name: "Person" });
      send({ error: { message: "not found" } }, 404);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.META_GRAPH_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  await clean();
  const admin = await userByEmail("admin@lsre.example");
  await saveMetaApp(admin, { appId: "123456789", appSecret: "0123456789abcdef0123456789abcdef" });
  await db
    .insertInto("metaPages")
    .values({ pageId: PAGE, name: "Luxe Page", accessToken: sealSecret("page-token", "meta-v1"), subscribed: true, messagesOn: true, instagramId: IG })
    .execute();
});

const PHONES = ["+971501234567", "+971529998877", "+447700900123"];

async function clean() {
  const leadIds = db
    .selectFrom("leads")
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .select("leads.id")
    .where("contacts.primaryPhone", "in", PHONES);
  await db.deleteFrom("waConversations").where("phone", "in", PHONES).execute();
  await db.deleteFrom("notifications").where("kind", "=", "message_received").execute();
  const ids = (await leadIds.execute()).map((l) => `/leads/${l.id}`);
  if (ids.length) await db.deleteFrom("notifications").where("link", "in", ids).execute();
  await db.deleteFrom("leadAssignments").where("leadId", "in", leadIds).execute();
  await db.deleteFrom("leads").where("id", "in", leadIds).execute();
  await db.deleteFrom("contacts").where("primaryPhone", "in", PHONES).execute();
  await db.deleteFrom("dmThreads").execute();
  await db.deleteFrom("metaPages").execute();
  await db.deleteFrom("metaSettings").execute();
}

afterAll(async () => {
  server.close();
  delete process.env.META_GRAPH_URL;
  await clean();
  await db.destroy();
});

describe("phone numbers", () => {
  it("reads UAE and international numbers", () => {
    expect(normalizePhone("050 123 4567")).toBe("+971501234567");
    expect(normalizePhone("+971-50-1234567")).toBe("+971501234567");
    expect(normalizePhone("00971501234567")).toBe("+971501234567");
    expect(normalizePhone("501234567")).toBe("+971501234567");
    expect(normalizePhone("12345")).toBeNull();
    expect(findPhone("sure, my whatsapp is +44 7700 900123 thanks")).toBe("+447700900123");
    expect(findPhone("budget 2,500,000")).toBeNull();
  });
});

describe("social leads funnel", () => {
  it("admins choose the Sales Director and connect the WhatsApp number", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const director = await userByEmail("marina.manager@lsre.example");
    const agent = await userByEmail("agent.alex@lsre.example");
    expect(await errorCode(saveFunnelSettings(agent, { salesDirectorId: director.id, dmAutoReply: true, dmAskText: null, dmThanksText: null }))).toBe("forbidden");
    expect(await errorCode(saveFunnelSettings(admin, { salesDirectorId: agent.id, dmAutoReply: true, dmAskText: null, dmThanksText: null }))).toBe("invalid_reference");
    await saveFunnelSettings(admin, { salesDirectorId: director.id, dmAutoReply: true, dmAskText: null, dmThanksText: null });
    expect(await errorCode(saveWhatsApp(admin, { phoneNumberId: PHONE_ID, businessId: WABA, accessToken: "wrong" }))).toBe("invalid_input");
    await saveWhatsApp(admin, { phoneNumberId: PHONE_ID, businessId: WABA, accessToken: "wa-token" });
    const s = await db.selectFrom("metaSettings").select(["waDisplayPhone", "waAccessToken"]).executeTakeFirstOrThrow();
    expect(s.waDisplayPhone).toBe("+971 4 555 0000");
    expect(s.waAccessToken).not.toContain("wa-token");
  });

  it("answers a Messenger message by asking for the WhatsApp number, once", async () => {
    sent.length = 0;
    const ev = (mid: string, text: string) => ({ sender: { id: "5550001" }, recipient: { id: PAGE }, message: { mid, text } });
    expect(await handleDm("page", PAGE, ev("m.1", "Hi, is the Marina 2BR still available?"))).toBe("asked");
    expect(sent).toHaveLength(1);
    const reply = (sent[0].body.message as { text: string }).text;
    expect(reply).toContain("WhatsApp number");
    expect(reply).toContain("https://wa.me/97145550000?text=");
    // A second message soon after is not answered again.
    expect(await handleDm("page", PAGE, ev("m.2", "Also the price?"))).toBe("noted");
    expect(sent).toHaveLength(1);
    // Our own replies coming back (echo) are ignored.
    expect(await handleDm("page", PAGE, { ...ev("m.3", "x"), message: { mid: "m.3", text: "x", is_echo: true } })).toBe("ignored");
  });

  it("creates the lead for the Sales Director when they send their number", async () => {
    sent.length = 0;
    const r = await handleDm("page", PAGE, { sender: { id: "5550001" }, recipient: { id: PAGE }, message: { mid: "m.4", text: "Sure: 050 123 4567" } });
    expect(r).toBe("lead");
    expect((sent[0].body.message as { text: string }).text).toContain("contact you on WhatsApp");
    const director = await userByEmail("marina.manager@lsre.example");
    const queue = await directorQueue(director);
    const lead = queue.find((l) => l.primaryPhone === "+971501234567");
    expect(lead).toMatchObject({ source: "facebook", fullName: "Dm Person" });
    expect(lead?.enquiry).toContain("Marina 2BR");
    expect(lead?.chatId).toBeTruthy();
    const row = await db.selectFrom("leads").select(["ownerUserId", "awaitingDirector"]).where("id", "=", lead!.id).executeTakeFirstOrThrow();
    expect(row).toEqual({ ownerUserId: director.id, awaitingDirector: true });
    // Agents don't see the director's list.
    expect(await errorCode(directorQueue(await userByEmail("agent.alex@lsre.example")))).toBe("forbidden");
  });

  it("an Instagram DM person who taps the WhatsApp link becomes an Instagram lead", async () => {
    await handleDm("instagram", IG, { sender: { id: "7770001" }, recipient: { id: IG }, message: { mid: "i.1", text: "price list please" } });
    const thread = await db.selectFrom("dmThreads").select("ref").where("senderId", "=", "7770001").executeTakeFirstOrThrow();
    await handleWhatsApp({
      contacts: [{ wa_id: "971529998877", profile: { name: "Insta Person" } }],
      messages: [{ from: "971529998877", id: "wamid.in1", type: "text", text: { body: `Hello, I'm contacting you from Instagram (ref ${thread.ref})` } }],
    });
    const lead = await db
      .selectFrom("leads")
      .innerJoin("contacts", "contacts.id", "leads.contactId")
      .select(["leads.source", "leads.awaitingDirector", "leads.enquiry"])
      .where("contacts.primaryPhone", "=", "+971529998877")
      .executeTakeFirstOrThrow();
    expect(lead.source).toBe("instagram");
    expect(lead.awaitingDirector).toBe(true);
    expect(lead.enquiry).toContain("price list please");
    // The same WhatsApp message delivered twice is stored once.
    expect(await handleWhatsApp({ messages: [{ from: "971529998877", id: "wamid.in1", type: "text", text: { body: "dup" } }] })).toBe(0);
  });

  it("the director hands the lead to an agent, who chats on WhatsApp within Meta's rules", async () => {
    const director = await userByEmail("marina.manager@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const noura = await userByEmail("agent.noura@lsre.example");
    const lead = (await directorQueue(director)).find((l) => l.primaryPhone === "+971501234567")!;
    expect(await assignLead(director, lead.id, alex.id)).toBe("applied");
    expect((await directorQueue(director)).some((l) => l.id === lead.id)).toBe(false);

    const chats = await listChats(alex);
    const chat = chats.find((c) => c.phone === "+971501234567")!;
    expect(chat).toBeTruthy();
    expect((await listChats(noura)).some((c) => c.id === chat.id)).toBe(false);
    expect(await errorCode(getChat(noura, chat.id))).toBe("forbidden");

    // The client never wrote on WhatsApp: free text is refused, a template works.
    expect((await getChat(alex, chat.id)).windowOpen).toBe(false);
    expect(await errorCode(sendChatText(alex, chat.id, "Hi!"))).toBe("invalid_input");
    // Only approved templates, and never Meta's locked hello_world sample.
    expect((await waTemplates(true)).map((t) => t.name)).toEqual(["enquiry_followup"]);
    sent.length = 0;
    await sendChatTemplate(alex, chat.id, "enquiry_followup", "en", ["Dm", "Alex"]);
    expect(sent[0]).toMatchObject({
      path: `/${PHONE_ID}/messages`,
      body: { to: "971501234567", type: "template", template: { name: "enquiry_followup", components: [{ parameters: [{ text: "Dm" }, { text: "Alex" }] }] } },
    });
    await handleWhatsApp({ statuses: [{ id: "wamid.out1", status: "delivered" }] });
    let view = await getChat(alex, chat.id);
    expect(view.messages.at(-1)).toMatchObject({ body: "Hello Dm, this is Alex from Luxe Signature.", status: "delivered" });

    // The client replies: Alex is notified and may type freely.
    await handleWhatsApp({ messages: [{ from: "971501234567", id: "wamid.in2", type: "text", text: { body: "Yes, call me at 5pm" } }] });
    const n = await db.selectFrom("notifications").select(["kind", "link"]).where("userId", "=", alex.id).where("kind", "=", "message_received").executeTakeFirstOrThrow();
    expect(n.link).toBe(`/whatsapp?c=${chat.id}`);
    view = await getChat(alex, chat.id);
    expect(view.windowOpen).toBe(true);
    await sendChatText(alex, chat.id, "Great, talk at 5.");
    expect(sent.at(-1)?.body).toMatchObject({ type: "text", text: { body: "Great, talk at 5." } });
    const l = await db.selectFrom("leads").select(["status", "lastActivityAt"]).where("id", "=", lead.id).executeTakeFirstOrThrow();
    expect(l.status).toBe("contacted");
    expect(l.lastActivityAt).not.toBeNull();

    // Only admins delete messages; the chat's preview falls back to the message before.
    await handleWhatsApp({ messages: [{ from: "971501234567", id: "wamid.in9", type: "text", text: { body: "My bank account is 1234" } }] });
    view = await getChat(alex, chat.id);
    const lastMsg = view.messages.at(-1)!;
    expect(lastMsg.body).toBe("My bank account is 1234");
    expect(await errorCode(deleteChatMessage(alex, lastMsg.id))).toBe("forbidden");
    await deleteChatMessage(await userByEmail("admin@lsre.example"), lastMsg.id);
    view = await getChat(alex, chat.id);
    expect(view.messages.some((x) => x.id === lastMsg.id)).toBe(false);
    const conv = await db.selectFrom("waConversations").select("lastPreview").where("id", "=", chat.id).executeTakeFirstOrThrow();
    expect(conv.lastPreview).toBe("Great, talk at 5.");
  });

  it("a stranger writing to the WhatsApp number becomes a WhatsApp lead for the director", async () => {
    await handleWhatsApp({
      contacts: [{ wa_id: "447700900123", profile: { name: "Walk In Uk" } }],
      messages: [{ from: "447700900123", id: "wamid.in3", type: "text", text: { body: "Looking for a villa" } }],
    });
    const director = await userByEmail("marina.manager@lsre.example");
    const lead = (await directorQueue(director)).find((x) => x.primaryPhone === "+447700900123");
    expect(lead).toMatchObject({ source: "whatsapp", fullName: "Walk In Uk", lastPreview: "Looking for a villa" });
  });

  it("shows admins the month's WhatsApp messages and Meta's charges", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    expect(await errorCode(waUsage(alex))).toBe("forbidden");
    const u = await waUsage(admin, "this");
    expect(u.received).toBeGreaterThanOrEqual(2);
    expect(u.templates).toBeGreaterThanOrEqual(1);
    expect(u.replies).toBeGreaterThanOrEqual(1);
    expect(u.byAgent.find((a) => a.userId === alex.id)).toMatchObject({ templates: 1, replies: 1 });
    expect(pricingFields).toContain(`pricing_analytics.start(${Math.floor(u.from.getTime() / 1000)})`);
    expect(u.metaError).toBeNull();
    expect(u.meta?.currency).toBe("USD");
    expect(u.meta?.total).toBeCloseTo(0.26);
    expect(u.meta?.rows[0]).toMatchObject({ category: "UTILITY", paid: true, volume: 5 });
    expect(u.meta?.rows.find((r) => r.category === "SERVICE")).toMatchObject({ paid: false, volume: 9, cost: 0 });
  });

  it("lets admins delete a whole chat; the lead stays", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const director = await userByEmail("marina.manager@lsre.example");
    const chat = (await listChats(admin)).find((c) => c.phone === "+447700900123")!;
    expect(await errorCode(deleteChat(director, chat.id))).toBe("forbidden");
    await deleteChat(admin, chat.id);
    expect((await listChats(admin)).some((c) => c.id === chat.id)).toBe(false);
    expect(await db.selectFrom("waMessages").select("id").where("conversationId", "=", chat.id).execute()).toHaveLength(0);
    expect((await directorQueue(director)).some((x) => x.primaryPhone === "+447700900123")).toBe(true);
    // Closing the lead takes it off the director's list.
    const leadId = (await directorQueue(director)).find((x) => x.primaryPhone === "+447700900123")!.id;
    await db.updateTable("leads").set({ status: "lost" }).where("id", "=", leadId).execute();
    expect((await directorQueue(director)).some((x) => x.id === leadId)).toBe(false);
  });
});

describe("usage period", () => {
  it("follows the calendar month in Dubai time", () => {
    // 31 Dec 2026, 21:00 UTC is already 1 Jan 2027 in Dubai.
    const now = new Date("2026-12-31T21:00:00Z");
    expect(usagePeriod("this", now)).toEqual({ from: new Date("2026-12-31T20:00:00Z"), to: new Date("2027-01-31T20:00:00Z") });
    expect(usagePeriod("last", now)).toEqual({ from: new Date("2026-11-30T20:00:00Z"), to: new Date("2026-12-31T20:00:00Z") });
  });
});
