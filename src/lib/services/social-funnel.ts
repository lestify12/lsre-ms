import "server-only";
import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { audit, getDb, type Trx } from "../db";
import { can, recordScope, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { notify } from "../notifications";
import { openSecret, sealSecret } from "../push-keys";
import { intakeLead } from "./lead-intake";
import { MetaApiError, metaGraph, pageToken, settingsRow } from "./meta-leads";

/**
 * The social media leads funnel (set up in Admin → Meta & WhatsApp):
 * 1. Facebook / Instagram lead forms (meta-leads.ts) and DMs to the Page or Instagram account come in.
 *    A DM is answered at once, asking for the person's WhatsApp number (with a one-tap WhatsApp link).
 * 2. Every new social lead goes to the Sales Director (leads.awaiting_director), who hands it to an agent.
 * 3. The agent talks to the client from the CRM on the company WhatsApp number (WhatsApp Cloud API):
 *    an approved template starts a chat; after the client writes, free text for 24 hours (Meta's rule).
 * Clients who write to the WhatsApp number first become a lead the same way.
 */

const SECRET_PURPOSE = "meta-v1";
const WINDOW_MS = 24 * 60 * 60 * 1000;
const ASK_AGAIN_MS = 12 * 60 * 60 * 1000;
const CLOSED: string[] = ["converted", "lost"];

export const DEFAULT_ASK_TEXT =
  "Thank you for contacting Luxe Signature Real Estate! To help you faster, please reply with your WhatsApp number with country code (for example +971 50 123 4567).\nOr chat with us on WhatsApp now: {link}";
export const DEFAULT_THANKS_TEXT = "Thank you! One of our property advisors will contact you on WhatsApp shortly.";

function requireAdmin(user: CurrentUser) {
  if (!can(user, "manageSettings")) throw new DomainError("forbidden");
}

const wrap = (err: unknown) => (err instanceof MetaApiError ? new DomainError("invalid_input", err.message) : err);

// ---- Phone numbers ----------------------------------------------------------------------------------------

/**
 * A phone number written by a person ("050 123 4567", "+971-50-1234567", "00971501234567") as +<digits>,
 * or null. Numbers starting with 0 (or a bare 5xxxxxxxx) are taken as UAE numbers.
 */
export function normalizePhone(raw: string): string | null {
  const plus = raw.trim().startsWith("+");
  let d = raw.replace(/\D/g, "");
  if (!plus) {
    if (d.startsWith("00")) d = d.slice(2);
    else if (d.length === 10 && d.startsWith("05")) d = `971${d.slice(1)}`;
    else if (d.length === 9 && d.startsWith("5")) d = `971${d}`;
  }
  if (d.length < 9 || d.length > 15 || d.startsWith("0")) return null;
  return `+${d}`;
}

/** The first phone number in a message, if any. */
export function findPhone(text: string): string | null {
  for (const m of text.matchAll(/\+?\d[\d\s\-().]{7,20}\d/g)) {
    const p = normalizePhone(m[0]);
    if (p) return p;
  }
  return null;
}

const digits = (phone: string) => phone.replace(/\D/g, "");

// ---- Settings ---------------------------------------------------------------------------------------------

export async function funnelSettings() {
  const s = await settingsRow();
  return {
    salesDirectorId: s.salesDirectorId,
    dmAutoReply: s.dmAutoReply,
    dmAskText: s.dmAskText ?? DEFAULT_ASK_TEXT,
    dmThanksText: s.dmThanksText ?? DEFAULT_THANKS_TEXT,
    wa: {
      phoneNumberId: s.waPhoneNumberId,
      businessId: s.waBusinessId,
      hasToken: Boolean(s.waAccessToken),
      displayPhone: s.waDisplayPhone,
      verifiedName: s.waVerifiedName,
    },
  };
}

export async function saveFunnelSettings(
  user: CurrentUser,
  input: { salesDirectorId: string | null; dmAutoReply: boolean; dmAskText: string | null; dmThanksText: string | null },
) {
  requireAdmin(user);
  const db = getDb();
  if (input.salesDirectorId) {
    const d = await db.selectFrom("users").select("role").where("id", "=", input.salesDirectorId).where("isActive", "=", true).executeTakeFirst();
    if (!d || !can(d, "assignLeads")) throw new DomainError("invalid_reference");
  }
  await settingsRow();
  await db
    .updateTable("metaSettings")
    .set({
      salesDirectorId: input.salesDirectorId,
      dmAutoReply: input.dmAutoReply,
      dmAskText: input.dmAskText?.trim() || null,
      dmThanksText: input.dmThanksText?.trim() || null,
      updatedAt: new Date(),
    })
    .where("id", "=", true)
    .execute();
  await audit(db, user, "update", "meta_settings", null, { new: { salesDirectorId: input.salesDirectorId, dmAutoReply: input.dmAutoReply } });
}

async function waConfig(): Promise<{ phoneNumberId: string; businessId: string | null; token: string; displayPhone: string | null } | null> {
  const s = await settingsRow();
  const token = s.waAccessToken ? openSecret(s.waAccessToken, SECRET_PURPOSE) : null;
  if (!s.waPhoneNumberId || !token) return null;
  return { phoneNumberId: s.waPhoneNumberId, businessId: s.waBusinessId, token, displayPhone: s.waDisplayPhone };
}

/**
 * Saves the company WhatsApp number (Cloud API): checks it with Meta, then subscribes the app to the
 * WhatsApp Business Account so incoming messages reach the webhook.
 */
export async function saveWhatsApp(user: CurrentUser, input: { phoneNumberId: string; businessId: string; accessToken?: string }) {
  requireAdmin(user);
  if (!/^\d{5,25}$/.test(input.phoneNumberId) || !/^\d{5,25}$/.test(input.businessId)) throw new DomainError("invalid_input", "ID");
  const s = await settingsRow();
  const token = input.accessToken?.trim() || (s.waAccessToken ? openSecret(s.waAccessToken, SECRET_PURPOSE) : null);
  if (!token) throw new DomainError("invalid_input", "Access token");
  let info: { display_phone_number?: string; verified_name?: string };
  try {
    info = await metaGraph(input.phoneNumberId, { params: { fields: "display_phone_number,verified_name" }, bearer: token });
    await metaGraph(`${input.businessId}/subscribed_apps`, { method: "POST", bearer: token });
  } catch (err) {
    throw wrap(err);
  }
  const db = getDb();
  await db
    .updateTable("metaSettings")
    .set({
      waPhoneNumberId: input.phoneNumberId,
      waBusinessId: input.businessId,
      waAccessToken: sealSecret(token, SECRET_PURPOSE),
      waDisplayPhone: info.display_phone_number ?? null,
      waVerifiedName: info.verified_name ?? null,
      updatedAt: new Date(),
    })
    .where("id", "=", true)
    .execute();
  await audit(db, user, "update", "meta_settings", null, { new: { whatsapp: info.display_phone_number ?? input.phoneNumberId } });
}

/**
 * Admins remove one WhatsApp message from the CRM (for example one holding bank details). WhatsApp has no way to
 * remove it from the client's phone, so this only deletes the CRM's copy. The audit log keeps no message text.
 */
export async function deleteChatMessage(user: CurrentUser, messageId: string) {
  requireAdmin(user);
  await getDb()
    .transaction()
    .execute(async (trx) => {
      const msg = await trx.selectFrom("waMessages").select(["id", "conversationId", "direction"]).where("id", "=", messageId).executeTakeFirst();
      if (!msg) throw new DomainError("not_found");
      await trx.deleteFrom("waMessages").where("id", "=", msg.id).execute();
      const last = await trx
        .selectFrom("waMessages")
        .select(["body", "createdAt"])
        .where("conversationId", "=", msg.conversationId)
        .orderBy("createdAt", "desc")
        .limit(1)
        .executeTakeFirst();
      await trx
        .updateTable("waConversations")
        .set({ lastPreview: last ? last.body.slice(0, 140) : null, lastMessageAt: last ? last.createdAt : null })
        .where("id", "=", msg.conversationId)
        .execute();
      await audit(trx, user, "delete", "wa_message", msg.id, { old: { conversationId: msg.conversationId, direction: msg.direction } });
    });
}

/**
 * Admins remove a whole WhatsApp chat from the CRM (its messages go with it). The client keeps their copy, and the
 * chat's lead stays: close it on the lead page if it isn't a real enquiry. A new message from the number starts a new chat.
 */
export async function deleteChat(user: CurrentUser, conversationId: string) {
  requireAdmin(user);
  await getDb()
    .transaction()
    .execute(async (trx) => {
      const conv = await trx.selectFrom("waConversations").select(["id", "leadId"]).where("id", "=", conversationId).executeTakeFirst();
      if (!conv) throw new DomainError("not_found");
      await trx.deleteFrom("waConversations").where("id", "=", conv.id).execute();
      await audit(trx, user, "delete", "wa_conversation", conv.id, { old: { leadId: conv.leadId } });
    });
}

export async function removeWhatsApp(user: CurrentUser) {
  requireAdmin(user);
  await getDb()
    .updateTable("metaSettings")
    .set({ waPhoneNumberId: null, waBusinessId: null, waAccessToken: null, waDisplayPhone: null, waVerifiedName: null, updatedAt: new Date() })
    .where("id", "=", true)
    .execute();
  await audit(getDb(), user, "update", "meta_settings", null, { new: { whatsapp: null } });
}

export type WaTemplate = { name: string; language: string; body: string; params: number };

let templateCache: { at: number; list: WaTemplate[] } | null = null;

/** The approved message templates of the WhatsApp Business Account (kept 5 minutes). */
export async function waTemplates(fresh = false): Promise<WaTemplate[]> {
  if (!fresh && templateCache && Date.now() - templateCache.at < 5 * 60_000) return templateCache.list;
  const cfg = await waConfig();
  if (!cfg?.businessId) return [];
  const res = await metaGraph<{ data?: { name: string; language: string; status: string; components?: { type: string; text?: string }[] }[] }>(
    `${cfg.businessId}/message_templates`,
    { params: { fields: "name,language,status,components", limit: "200" }, bearer: cfg.token },
  );
  const list = (res.data ?? [])
    // hello_world is Meta's locked sample template: it can't be deleted, so keep it out of the agents' list.
    .filter((t) => t.status === "APPROVED" && t.name !== "hello_world")
    .map((t) => {
      const body = t.components?.find((c) => c.type === "BODY")?.text ?? "";
      const params = new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1])).size;
      return { name: t.name, language: t.language, body, params };
    });
  templateCache = { at: Date.now(), list };
  return list;
}

export type WaUsageMonth = "this" | "last";

export type WaUsage = {
  from: Date;
  /** End of the period (exclusive). */
  to: Date;
  /** From the CRM's own records. */
  received: number;
  replies: number;
  templates: number;
  failed: number;
  byAgent: { userId: string; name: string; replies: number; templates: number }[];
  /** Meta's own figures (pricing analytics); null when Meta could not be asked. */
  meta: { currency: string | null; total: number; rows: { category: string; paid: boolean; volume: number; cost: number }[] } | null;
  metaError: string | null;
};

const DUBAI_OFFSET_MS = 4 * 3600_000;

/** The calendar month in Dubai time (UTC+4, no daylight saving): this one, or the one before. */
export function usagePeriod(which: WaUsageMonth, now = new Date()): { from: Date; to: Date } {
  const local = new Date(now.getTime() + DUBAI_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth() - (which === "last" ? 1 : 0);
  return { from: new Date(Date.UTC(y, m, 1) - DUBAI_OFFSET_MS), to: new Date(Date.UTC(y, m + 1, 1) - DUBAI_OFFSET_MS) };
}

type PricingPoint = { volume?: number; cost?: number; pricing_category?: string; pricing_type?: string };
const pricingCache = new Map<string, { at: number; value: NonNullable<WaUsage["meta"]> }>();

/** What Meta reports the company was charged for WhatsApp messages in the period (kept 10 minutes). */
async function metaPricing(from: Date, to: Date): Promise<NonNullable<WaUsage["meta"]>> {
  const cfg = await waConfig();
  if (!cfg?.businessId) throw new MetaApiError("The WhatsApp Business Account ID is not set.");
  const start = Math.floor(from.getTime() / 1000);
  const end = Math.floor(Math.min(to.getTime(), Date.now()) / 1000);
  const key = `${cfg.businessId}:${start}`;
  const hit = pricingCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  const res = await metaGraph<{ currency?: string; pricing_analytics?: { data?: { data_points?: PricingPoint[] }[] } }>(cfg.businessId, {
    params: {
      fields: `currency,pricing_analytics.start(${start}).end(${end}).granularity(DAILY).dimensions(["PRICING_CATEGORY","PRICING_TYPE"])`,
    },
    bearer: cfg.token,
    version: "v23.0",
  });
  const sums = new Map<string, { category: string; paid: boolean; volume: number; cost: number }>();
  for (const p of (res.pricing_analytics?.data ?? []).flatMap((d) => d.data_points ?? [])) {
    const category = (p.pricing_category ?? "OTHER").toUpperCase();
    const paid = (p.pricing_type ?? "REGULAR").toUpperCase() === "REGULAR";
    const row = sums.get(`${category}:${paid}`) ?? { category, paid, volume: 0, cost: 0 };
    row.volume += p.volume ?? 0;
    row.cost += p.cost ?? 0;
    sums.set(`${category}:${paid}`, row);
  }
  const rows = [...sums.values()].sort((a, b) => b.cost - a.cost || b.volume - a.volume);
  const value = { currency: res.currency ?? null, total: rows.reduce((t, r) => t + r.cost, 0), rows };
  pricingCache.set(key, { at: Date.now(), value });
  return value;
}

/** WhatsApp messages and their cost in a month (admins): counts from the CRM, charges from Meta. */
export async function waUsage(user: CurrentUser, which: WaUsageMonth = "this"): Promise<WaUsage> {
  requireAdmin(user);
  const { from, to } = usagePeriod(which);
  const db = getDb();
  const counts = await db
    .selectFrom("waMessages")
    .select(["direction", "kind", sql<boolean>`status = 'failed'`.as("failed"), db.fn.countAll<string>().as("n")])
    .where("createdAt", ">=", from)
    .where("createdAt", "<", to)
    .groupBy(["direction", "kind", sql`status = 'failed'`])
    .execute();
  const sum = (f: (r: (typeof counts)[number]) => boolean) => counts.filter(f).reduce((t, r) => t + Number(r.n), 0);
  const agents = await db
    .selectFrom("waMessages")
    .innerJoin("users", "users.id", "waMessages.sentBy")
    .select([
      "users.id as userId",
      "users.fullName as name",
      sql<string>`count(*) filter (where wa_messages.kind = 'template')`.as("templates"),
      sql<string>`count(*) filter (where wa_messages.kind <> 'template')`.as("replies"),
    ])
    .where("waMessages.direction", "=", "outbound")
    .where("waMessages.status", "<>", "failed")
    .where("waMessages.createdAt", ">=", from)
    .where("waMessages.createdAt", "<", to)
    .groupBy(["users.id", "users.fullName"])
    .execute();
  let meta: WaUsage["meta"] = null;
  let metaError: string | null = null;
  try {
    meta = await metaPricing(from, to);
  } catch (err) {
    metaError = err instanceof Error ? err.message : "failed";
  }
  return {
    from,
    to,
    received: sum((r) => r.direction === "inbound"),
    replies: sum((r) => r.direction === "outbound" && r.kind !== "template" && !r.failed),
    templates: sum((r) => r.direction === "outbound" && r.kind === "template" && !r.failed),
    failed: sum((r) => r.direction === "outbound" && r.failed),
    byAgent: agents
      .map((a) => ({ userId: a.userId, name: a.name, replies: Number(a.replies), templates: Number(a.templates) }))
      .sort((a, b) => b.templates - a.templates || b.replies - a.replies),
    meta,
    metaError,
  };
}

/** A link that opens a WhatsApp chat with the company number, with a first message carrying the DM's ref. */
async function waLink(ref: string, platform: string): Promise<string | null> {
  const s = await settingsRow();
  if (!s.waDisplayPhone) return null;
  const text = `Hello, I'm contacting you from ${platform === "instagram" ? "Instagram" : "Facebook"} (ref ${ref})`;
  return `https://wa.me/${digits(s.waDisplayPhone)}?text=${encodeURIComponent(text)}`;
}

// ---- Leads for the Sales Director -------------------------------------------------------------------------

async function directorId(): Promise<string | null> {
  return (await settingsRow()).salesDirectorId;
}

/** Creates the lead, routed to the Sales Director (or the pool when none is chosen). */
async function createSocialLead(
  trx: Trx,
  row: { name: string; phone: string; source: "facebook" | "instagram" | "whatsapp"; reference: string; message: string },
): Promise<string | null> {
  const r = await intakeLead(
    trx,
    null,
    { name: row.name.slice(0, 200), phone: row.phone, source: row.source, reference: row.reference, message: row.message.slice(0, 4000) || undefined },
    { teamId: null, mode: "pool", directorId: await directorId() },
  );
  if (r.status === "created") return r.leadId;
  const existing = await trx.selectFrom("leads").select("id").where("source", "=", row.source).where("sourceReference", "=", row.reference).executeTakeFirst();
  return existing?.id ?? null;
}

/** An open lead of the client with this phone number, newest first. */
async function openLeadForPhone(trx: Trx, phone: string): Promise<string | null> {
  const row = await trx
    .selectFrom("leads")
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .select("leads.id")
    .where("leads.status", "not in", ["converted", "lost"])
    .where((eb) =>
      eb.or([
        eb(sql`regexp_replace(coalesce(contacts.primary_phone, ''), '\\D', '', 'g')`, "=", digits(phone)),
        eb(sql`regexp_replace(coalesce(contacts.whatsapp_phone, ''), '\\D', '', 'g')`, "=", digits(phone)),
      ]),
    )
    .orderBy("leads.createdAt", "desc")
    .executeTakeFirst();
  return row?.id ?? null;
}

/** Ties the WhatsApp chat of this number to a lead (creating the chat if needed). */
async function linkChat(trx: Trx, phone: string, leadId: string, name: string | null) {
  await trx
    .insertInto("waConversations")
    .values({ phone, leadId, profileName: name })
    .onConflict((oc) => oc.column("phone").doUpdateSet({ leadId }))
    .execute();
}

export function canSeeAllChats(user: CurrentUser, director: string | null) {
  return recordScope(user) === "all" || user.id === director;
}

/** Social leads the Sales Director has not handed to an agent yet. */
export async function directorQueue(user: CurrentUser) {
  const director = await directorId();
  if (!canSeeAllChats(user, director) || !can(user, "assignLeads")) throw new DomainError("forbidden");
  return getDb()
    .selectFrom("leads")
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .leftJoin("waConversations", "waConversations.leadId", "leads.id")
    .select([
      "leads.id",
      "leads.source",
      "leads.leadType",
      "leads.enquiry",
      "leads.createdAt",
      "leads.teamId",
      "contacts.fullName",
      "contacts.primaryPhone",
      "waConversations.id as chatId",
      "waConversations.lastPreview",
    ])
    .where("leads.awaitingDirector", "=", true)
    .where("leads.status", "not in", ["lost", "converted"])
    .orderBy("leads.createdAt", "asc")
    .execute();
}

/** Whether this person sees the "To assign" list, and how many leads wait there (counted for the Sales Director). */
export async function directorQueueNav(user: CurrentUser): Promise<{ visible: boolean; count: number }> {
  if (!can(user, "assignLeads")) return { visible: false, count: 0 };
  const director = await directorId();
  if (!canSeeAllChats(user, director)) return { visible: false, count: 0 };
  if (user.id !== director) return { visible: true, count: 0 };
  const r = await getDb().selectFrom("leads").select((eb) => eb.fn.countAll<string>().as("n")).where("awaitingDirector", "=", true).where("status", "not in", ["lost", "converted"]).executeTakeFirstOrThrow();
  return { visible: true, count: Number(r.n) };
}

// ---- Messenger and Instagram DMs --------------------------------------------------------------------------

export type MessagingEvent = {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: { mid?: string; text?: string; is_echo?: boolean; attachments?: unknown[] };
};

async function sendDm(pageId: string, recipientId: string, text: string) {
  const token = await pageToken(pageId);
  await metaGraph("me/messages", { token, json: { recipient: { id: recipientId }, messaging_type: "RESPONSE", message: { text } } });
}

async function senderName(pageId: string, platform: string, senderId: string): Promise<string | null> {
  try {
    const token = await pageToken(pageId);
    if (platform === "instagram") {
      const p = await metaGraph<{ name?: string; username?: string }>(senderId, { params: { fields: "name,username" }, token });
      return p.name || (p.username ? `@${p.username}` : null);
    }
    const p = await metaGraph<{ first_name?: string; last_name?: string; name?: string }>(senderId, { params: { fields: "first_name,last_name,name" }, token });
    return p.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || null;
  } catch {
    return null;
  }
}

/**
 * One message someone sent to a Page (object "page") or Instagram account (object "instagram").
 * Asks for their WhatsApp number; once they give one, creates the lead for the Sales Director.
 */
export async function handleDm(object: string, entryId: string, ev: MessagingEvent): Promise<"lead" | "asked" | "noted" | "ignored"> {
  const senderId = ev.sender?.id;
  if (!senderId || !ev.message || ev.message.is_echo) return "ignored";
  const platform = object === "instagram" ? "instagram" : "facebook";
  const db = getDb();
  const page =
    platform === "instagram"
      ? await db.selectFrom("metaPages").select("pageId").where("instagramId", "=", entryId).executeTakeFirst()
      : await db.selectFrom("metaPages").select("pageId").where("pageId", "=", entryId).executeTakeFirst();
  if (!page || senderId === entryId) return "ignored";
  const text = (ev.message.text ?? (ev.message.attachments?.length ? "[attachment]" : "")).trim();
  if (!text) return "ignored";

  const s = await settingsRow();
  await db
    .insertInto("dmThreads")
    .values({ platform, senderId, pageId: page.pageId, ref: randomBytes(4).toString("hex").toUpperCase().slice(0, 6) })
    .onConflict((oc) => oc.columns(["platform", "senderId"]).doNothing())
    .execute();
  let thread = await db.selectFrom("dmThreads").selectAll().where("platform", "=", platform).where("senderId", "=", senderId).executeTakeFirstOrThrow();
  const name = thread.name ?? (await senderName(page.pageId, platform, senderId));
  const transcript = `${thread.transcript}${thread.transcript ? "\n" : ""}${text}`.slice(-3000);
  await db
    .updateTable("dmThreads")
    .set({ name, transcript, pageId: page.pageId, updatedAt: new Date() })
    .where("platform", "=", platform)
    .where("senderId", "=", senderId)
    .execute();
  thread = { ...thread, name, transcript };

  if (thread.leadId) return "noted";
  const phone = findPhone(text);
  if (phone) {
    await db.transaction().execute(async (trx) => {
      const leadId = await createSocialLead(trx, {
        name: name ?? (platform === "instagram" ? "Instagram contact" : "Facebook contact"),
        phone,
        source: platform,
        reference: `${platform}:${senderId}`,
        message: `${platform === "instagram" ? "Instagram" : "Facebook"} message:\n${transcript}`,
      });
      await trx.updateTable("dmThreads").set({ phone, leadId }).where("platform", "=", platform).where("senderId", "=", senderId).execute();
      if (leadId) await linkChat(trx, phone, leadId, name);
    });
    if (s.dmAutoReply) await sendDm(page.pageId, senderId, s.dmThanksText ?? DEFAULT_THANKS_TEXT).catch((e) => recordDmError(platform, senderId, e));
    return "lead";
  }
  if (!s.dmAutoReply) return "noted";
  if (thread.askedAt && Date.now() - new Date(thread.askedAt).getTime() < ASK_AGAIN_MS) return "noted";
  const link = await waLink(thread.ref, platform);
  const ask = (s.dmAskText ?? DEFAULT_ASK_TEXT)
    .split("\n")
    .filter((line) => link || !line.includes("{link}"))
    .join("\n")
    .replaceAll("{link}", link ?? "")
    .trim();
  try {
    await sendDm(page.pageId, senderId, ask);
    await db.updateTable("dmThreads").set({ askedAt: new Date(), lastError: null }).where("platform", "=", platform).where("senderId", "=", senderId).execute();
  } catch (e) {
    await recordDmError(platform, senderId, e);
  }
  return "asked";
}

async function recordDmError(platform: string, senderId: string, e: unknown) {
  await getDb()
    .updateTable("dmThreads")
    .set({ lastError: (e instanceof Error ? e.message : "failed").slice(0, 500) })
    .where("platform", "=", platform)
    .where("senderId", "=", senderId)
    .execute();
}

/** Recent DM conversations, for the admin screen. */
export async function recentDms(limit = 15) {
  return getDb()
    .selectFrom("dmThreads")
    .select(["platform", "senderId", "name", "phone", "leadId", "askedAt", "lastError", "updatedAt"])
    .orderBy("updatedAt", "desc")
    .limit(limit)
    .execute();
}

// ---- WhatsApp: incoming -----------------------------------------------------------------------------------

export type WaChangeValue = {
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: {
    from?: string;
    id?: string;
    type?: string;
    text?: { body?: string };
    button?: { text?: string };
    interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
    image?: { caption?: string };
    document?: { caption?: string; filename?: string };
  }[];
  statuses?: { id?: string; status?: string; errors?: { title?: string; message?: string; error_data?: { details?: string } }[] }[];
};

const STATUS_RANK: Record<string, number> = { sending: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

/** Messages and delivery updates Meta sends for the company WhatsApp number. */
export async function handleWhatsApp(value: WaChangeValue): Promise<number> {
  const db = getDb();
  for (const st of value.statuses ?? []) {
    if (!st.id || !st.status || STATUS_RANK[st.status] === undefined) continue;
    const err = st.errors?.[0];
    const msg = await db.selectFrom("waMessages").select("status").where("wamid", "=", st.id).executeTakeFirst();
    if (!msg || (STATUS_RANK[msg.status] ?? 0) >= STATUS_RANK[st.status]) continue;
    await db
      .updateTable("waMessages")
      .set({ status: st.status, error: err ? [err.title, err.error_data?.details ?? err.message].filter(Boolean).join(": ").slice(0, 500) : null })
      .where("wamid", "=", st.id)
      .execute();
  }
  let received = 0;
  for (const m of value.messages ?? []) {
    if (!m.from || !m.id) continue;
    const phone = normalizePhone(`+${m.from}`);
    if (!phone) continue;
    const profile = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null;
    const body =
      m.text?.body ??
      m.button?.text ??
      m.interactive?.button_reply?.title ??
      m.interactive?.list_reply?.title ??
      (m.image ? `[photo]${m.image.caption ? ` ${m.image.caption}` : ""}` : null) ??
      (m.document ? `[document] ${m.document.filename ?? ""}`.trim() : null) ??
      `[${m.type ?? "message"}]`;
    if (await receiveWhatsApp(phone, profile, m.id, body)) received++;
  }
  return received;
}

async function receiveWhatsApp(phone: string, profile: string | null, wamid: string, body: string): Promise<boolean> {
  return getDb().transaction().execute(async (trx) => {
    const seen = await trx.selectFrom("waMessages").select("id").where("wamid", "=", wamid).executeTakeFirst();
    if (seen) return false;
    await trx.insertInto("waConversations").values({ phone, profileName: profile }).onConflict((oc) => oc.column("phone").doNothing()).execute();
    const conv = await trx.selectFrom("waConversations").selectAll().where("phone", "=", phone).forUpdate().executeTakeFirstOrThrow();

    // Which lead this chat belongs to: the current one if still open, a DM's (by the ref in a wa.me
    // message), an open lead of the same client, or a new lead for the Sales Director.
    let leadId = conv.leadId;
    let created = false;
    if (leadId) {
      const l = await trx.selectFrom("leads").select("status").where("id", "=", leadId).executeTakeFirst();
      if (!l || CLOSED.includes(l.status)) leadId = null;
    }
    if (!leadId) {
      const ref = /\bref ([A-F0-9]{6})\b/i.exec(body)?.[1]?.toUpperCase();
      const thread = ref ? await trx.selectFrom("dmThreads").selectAll().where("ref", "=", ref).executeTakeFirst() : undefined;
      if (thread?.leadId) leadId = thread.leadId;
      else if (thread) {
        leadId = await createSocialLead(trx, {
          name: thread.name ?? profile ?? phone,
          phone,
          source: thread.platform as "facebook" | "instagram",
          reference: `${thread.platform}:${thread.senderId}`,
          message: `${thread.platform === "instagram" ? "Instagram" : "Facebook"} message:\n${thread.transcript}\n\nWhatsApp: ${body}`,
        });
        await trx.updateTable("dmThreads").set({ phone, leadId }).where("ref", "=", ref!).execute();
        created = true;
      }
    }
    if (!leadId) leadId = await openLeadForPhone(trx, phone);
    if (!leadId) {
      leadId = await createSocialLead(trx, { name: profile ?? phone, phone, source: "whatsapp", reference: `wa:${wamid}`, message: `WhatsApp: ${body}` });
      created = true;
    }

    const now = new Date();
    await trx.insertInto("waMessages").values({ conversationId: conv.id, direction: "inbound", body: body.slice(0, 4096), status: "received", wamid }).execute();
    await trx
      .updateTable("waConversations")
      .set({
        leadId,
        profileName: profile ?? conv.profileName,
        lastInboundAt: now,
        lastMessageAt: now,
        lastPreview: body.slice(0, 140),
        unread: sql`unread + 1`,
        // Guard: summarise and check the chat once it has been quiet for a few minutes.
        aiDueAt: sql`now() + interval '5 minutes'`,
        aiAttempts: 0,
      })
      .where("id", "=", conv.id)
      .execute();
    if (leadId && !created) {
      const lead = await trx
        .selectFrom("leads")
        .innerJoin("contacts", "contacts.id", "leads.contactId")
        .select(["leads.ownerUserId", "contacts.fullName"])
        .where("leads.id", "=", leadId)
        .executeTakeFirst();
      if (lead?.ownerUserId) {
        await notify(trx, [
          {
            userId: lead.ownerUserId,
            kind: "message_received",
            params: { name: lead.fullName, preview: body.slice(0, 140) },
            link: `/whatsapp?c=${conv.id}`,
            dedupeKey: `wa:${wamid}`,
          },
        ]);
      }
    }
    return true;
  });
}

// ---- WhatsApp: the agent's chat screen --------------------------------------------------------------------

async function chatAccess(user: CurrentUser, conversationId: string, write: boolean) {
  const db = getDb();
  const conv = await db
    .selectFrom("waConversations")
    .leftJoin("leads", "leads.id", "waConversations.leadId")
    .leftJoin("contacts", "contacts.id", "leads.contactId")
    .select([
      "waConversations.id",
      "waConversations.phone",
      "waConversations.profileName",
      "waConversations.leadId",
      "waConversations.lastInboundAt",
      "waConversations.unread",
      "waConversations.summary",
      "waConversations.flags",
      "leads.ownerUserId",
      "leads.teamId",
      "leads.status as leadStatus",
      "leads.awaitingDirector",
      "contacts.fullName",
    ])
    .where("waConversations.id", "=", conversationId)
    .executeTakeFirst();
  if (!conv) throw new DomainError("not_found");
  const director = await directorId();
  const owner = conv.ownerUserId === user.id;
  const all = canSeeAllChats(user, director);
  const team = recordScope(user) === "team" && user.role === "sales_manager" && conv.teamId !== null && conv.teamId === user.teamId;
  if (!(owner || all || team)) throw new DomainError("forbidden");
  // Writing: the lead's agent, or the Sales Director / management.
  if (write && !(owner || all)) throw new DomainError("forbidden");
  return { ...conv, isOwner: owner, director };
}

/** The chats this person may see: their own leads' chats; managers their team's; director and management all. */
export async function listChats(user: CurrentUser, filter: { q?: string } = {}) {
  const director = await directorId();
  let q = getDb()
    .selectFrom("waConversations")
    .leftJoin("leads", "leads.id", "waConversations.leadId")
    .leftJoin("contacts", "contacts.id", "leads.contactId")
    .leftJoin("users", "users.id", "leads.ownerUserId")
    .select([
      "waConversations.id",
      "waConversations.phone",
      "waConversations.profileName",
      "waConversations.lastMessageAt",
      "waConversations.lastInboundAt",
      "waConversations.lastPreview",
      "waConversations.unread",
      "waConversations.leadId",
      "waConversations.flags",
      "leads.ownerUserId",
      "leads.awaitingDirector",
      "contacts.fullName",
      "users.fullName as ownerName",
    ]);
  if (!canSeeAllChats(user, director)) {
    q = q.where((eb) =>
      user.role === "sales_manager" && user.teamId
        ? eb.or([eb("leads.ownerUserId", "=", user.id), eb("leads.teamId", "=", user.teamId)])
        : eb("leads.ownerUserId", "=", user.id),
    );
  }
  if (filter.q?.trim()) {
    const like = `%${filter.q.trim()}%`;
    q = q.where((eb) => eb.or([eb("contacts.fullName", "ilike", like), eb("waConversations.phone", "like", `%${digits(filter.q!)}%`)]));
  }
  return q.orderBy(sql`coalesce(wa_conversations.last_message_at, wa_conversations.created_at)`, "desc").limit(200).execute();
}

export async function getChat(user: CurrentUser, conversationId: string) {
  const conv = await chatAccess(user, conversationId, false);
  const db = getDb();
  const messages = await db
    .selectFrom("waMessages")
    .leftJoin("users", "users.id", "waMessages.sentBy")
    .select([
      "waMessages.id",
      "waMessages.direction",
      "waMessages.kind",
      "waMessages.body",
      "waMessages.status",
      "waMessages.error",
      "waMessages.createdAt",
      "users.fullName as sentByName",
    ])
    .where("waMessages.conversationId", "=", conversationId)
    .orderBy("waMessages.createdAt", "asc")
    .limit(500)
    .execute();
  if (conv.isOwner && conv.unread > 0) await db.updateTable("waConversations").set({ unread: 0 }).where("id", "=", conversationId).execute();
  const windowEndsAt = conv.lastInboundAt ? new Date(new Date(conv.lastInboundAt).getTime() + WINDOW_MS) : null;
  const all = canSeeAllChats(user, conv.director);
  return {
    ...conv,
    messages,
    windowOpen: Boolean(windowEndsAt && windowEndsAt.getTime() > Date.now()),
    windowEndsAt,
    canWrite: conv.isOwner || all,
    configured: Boolean(await waConfig()),
  };
}

/** Opens (or starts) the WhatsApp chat for a lead, by the client's WhatsApp or primary phone. */
export async function chatForLead(user: CurrentUser, leadId: string): Promise<string> {
  const db = getDb();
  const lead = await db
    .selectFrom("leads")
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .select(["leads.id", "leads.ownerUserId", "leads.teamId", "contacts.fullName", "contacts.primaryPhone", "contacts.whatsappPhone"])
    .where("leads.id", "=", leadId)
    .executeTakeFirst();
  if (!lead) throw new DomainError("not_found");
  const director = await directorId();
  const allowed = lead.ownerUserId === user.id || canSeeAllChats(user, director) || (user.role === "sales_manager" && lead.teamId === user.teamId);
  if (!allowed) throw new DomainError("forbidden");
  const phone = normalizePhone(lead.whatsappPhone ?? lead.primaryPhone ?? "");
  if (!phone) throw new DomainError("invalid_input", "phone");
  const existing = await db.selectFrom("waConversations").select(["id", "leadId"]).where("phone", "=", phone).executeTakeFirst();
  if (existing) {
    if (existing.leadId !== leadId) await db.updateTable("waConversations").set({ leadId }).where("id", "=", existing.id).execute();
    return existing.id;
  }
  const row = await db.insertInto("waConversations").values({ phone, leadId, profileName: lead.fullName }).returning("id").executeTakeFirstOrThrow();
  return row.id;
}

async function sendWa(
  user: CurrentUser,
  conv: { id: string; phone: string; leadId: string | null },
  payload: Record<string, unknown>,
  stored: { kind: string; body: string },
) {
  const cfg = await waConfig();
  if (!cfg) throw new DomainError("invalid_input", "WhatsApp is not set up");
  const db = getDb();
  const row = await db
    .insertInto("waMessages")
    .values({ conversationId: conv.id, direction: "outbound", kind: stored.kind, body: stored.body.slice(0, 4096), status: "sending", sentBy: user.id })
    .returning("id")
    .executeTakeFirstOrThrow();
  const now = new Date();
  try {
    const res = await metaGraph<{ messages?: { id: string }[] }>(`${cfg.phoneNumberId}/messages`, {
      bearer: cfg.token,
      json: { messaging_product: "whatsapp", recipient_type: "individual", to: digits(conv.phone), ...payload },
    });
    await db.updateTable("waMessages").set({ status: "sent", wamid: res.messages?.[0]?.id ?? null }).where("id", "=", row.id).execute();
  } catch (err) {
    await db.updateTable("waMessages").set({ status: "failed", error: (err instanceof Error ? err.message : "failed").slice(0, 500) }).where("id", "=", row.id).execute();
    throw wrap(err);
  } finally {
    await db
      .updateTable("waConversations")
      .set({ lastMessageAt: now, lastPreview: stored.body.slice(0, 140), aiDueAt: sql`now() + interval '5 minutes'`, aiAttempts: 0 })
      .where("id", "=", conv.id)
      .execute();
  }
  // Talking to the client counts as working the lead (it is not taken back to the pool).
  if (conv.leadId) {
    await db
      .updateTable("leads")
      .set({ lastActivityAt: now, status: sql`case when status = 'new' then 'contacted'::lead_status else status end` })
      .where("id", "=", conv.leadId)
      .execute();
  }
}

/** Free text: only within 24 hours of the client's last message (Meta's rule). */
export async function sendChatText(user: CurrentUser, conversationId: string, text: string) {
  const conv = await chatAccess(user, conversationId, true);
  const body = text.trim();
  if (!body) throw new DomainError("invalid_input");
  if (!conv.lastInboundAt || Date.now() - new Date(conv.lastInboundAt).getTime() > WINDOW_MS) {
    throw new DomainError("invalid_input", "the client has not written in the last 24 hours: send a template");
  }
  await sendWa(user, conv, { type: "text", text: { body: body.slice(0, 4096), preview_url: false } }, { kind: "text", body });
}

/** An approved template, which may start a chat at any time. */
export async function sendChatTemplate(user: CurrentUser, conversationId: string, name: string, language: string, params: string[]) {
  const conv = await chatAccess(user, conversationId, true);
  const tpl = (await waTemplates()).find((t) => t.name === name && t.language === language);
  if (!tpl) throw new DomainError("invalid_input", "template");
  const values = params.slice(0, tpl.params).map((p) => p.trim());
  if (values.length < tpl.params || values.some((v) => !v)) throw new DomainError("invalid_input", "template fields");
  const body = tpl.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => values[Number(n) - 1] ?? "");
  await sendWa(
    user,
    conv,
    {
      type: "template",
      template: {
        name,
        language: { code: language },
        ...(values.length ? { components: [{ type: "body", parameters: values.map((text) => ({ type: "text", text })) }] } : {}),
      },
    },
    { kind: "template", body },
  );
}

/** Unread chats for the sidebar badge. */
export async function unreadChats(user: CurrentUser): Promise<number> {
  const r = await getDb()
    .selectFrom("waConversations")
    .innerJoin("leads", "leads.id", "waConversations.leadId")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("leads.ownerUserId", "=", user.id)
    .where("waConversations.unread", ">", 0)
    .executeTakeFirstOrThrow();
  return Number(r.n);
}
