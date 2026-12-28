import "server-only";
import { createHash } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { getDb, type Trx } from "../db";
import type { Json } from "../db-types";
import type { CurrentUser } from "../auth/permissions";
import { addDays, todayInDubai } from "../format";
import { askJson, callAiServices } from "./call-ai";
import { canHear, RETENTION_DAYS, type CallDevice } from "./calls";

/**
 * Text messages between agents and clients, from the LSRE Calls app on company phones.
 *
 * Only messages with clients are kept. The phone first sends a hash of each number's last 9 digits (never the number
 * or the text) and the CRM answers which hashes belong to contacts; the phone then uploads only those messages, and
 * the CRM checks each number again. Bank messages, codes, family and other texts never leave the phone.
 *
 * Messages are grouped in one thread per agent and client. A few minutes after new messages arrive, the AI writes a
 * short summary of the thread and flags anything a manager should see. Messages are deleted after RETENTION_DAYS,
 * like call recordings, and the same people can read them: the agent, sales managers of the agent's team, management
 * and admins.
 */

const TAIL = 9;
const MAX_ATTEMPTS = 6;
/** New messages wait this long before the thread is summarised, so a quick exchange is summarised once. */
const SETTLE_MINUTES = 5;
/** A client's message unanswered for this long shows as waiting. */
export const WAITING_HOURS = 4;

const digits = (s: string) => s.replace(/\D/g, "");
const tail = (phone: string) => {
  const d = digits(phone);
  return d.length >= TAIL ? d.slice(-TAIL) : null;
};
/** What the phone sends instead of a number: sha256 of its last 9 digits, in hex. */
export const phoneHash = (t: string) => createHash("sha256").update(t).digest("hex");

const tailSql = (col: string) => sql<string>`right(regexp_replace(coalesce(${sql.ref(col)}, ''), '\\D', '', 'g'), ${TAIL})`;

// ---- Receiving ----------------------------------------------------------------------------------------------

export const smsMatchSchema = z.object({ hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(500) });

/** Which of the phone's hashed numbers belong to contacts in the CRM. */
export async function matchClients(hashes: string[]): Promise<string[]> {
  if (hashes.length === 0) return [];
  const rows = await sql<{ h: string }>`
    select distinct encode(sha256(convert_to(t, 'UTF8')), 'hex') as h
    from (
      select right(regexp_replace(coalesce(primary_phone, ''), '\\D', '', 'g'), ${TAIL}) as t from contacts
      union
      select right(regexp_replace(coalesce(whatsapp_phone, ''), '\\D', '', 'g'), ${TAIL}) from contacts
    ) x
    where length(t) = ${TAIL} and encode(sha256(convert_to(t, 'UTF8')), 'hex') in (${sql.join(hashes)})
  `.execute(getDb());
  return rows.rows.map((r) => r.h);
}

export const smsUploadSchema = z.object({
  messages: z
    .array(
      z.object({
        /** The message's id on the phone. */
        id: z.string().trim().min(1).max(100),
        phone: z.string().trim().max(40),
        direction: z.enum(["inbound", "outbound"]),
        body: z.string().max(5000),
        sentAt: z.iso.datetime({ offset: true }),
      }),
    )
    .max(100),
});
export type SmsUpload = z.infer<typeof smsUploadSchema>;

/** The client a number belongs to: their contact, and the lead to file under (the agent's own open lead first). */
async function clientFor(trx: Trx, t: string, agentId: string): Promise<{ contactId: string; leadId: string | null } | null> {
  const contacts = await trx
    .selectFrom("contacts")
    .select("id")
    .where((eb) => eb.or([eb(tailSql("primary_phone"), "=", t), eb(tailSql("whatsapp_phone"), "=", t)]))
    .orderBy("createdAt", "desc")
    .execute();
  if (contacts.length === 0) return null;
  const lead = await trx
    .selectFrom("leads")
    .select(["id", "contactId"])
    .where(
      "contactId",
      "in",
      contacts.map((c) => c.id),
    )
    .orderBy(
      sql`case when status in ('converted', 'lost') then 3 when status = 'in_pool' then 2 when owner_user_id = ${agentId} then 0 else 1 end`,
    )
    .orderBy("createdAt", "desc")
    .executeTakeFirst();
  return { contactId: lead?.contactId ?? contacts[0].id, leadId: lead?.id ?? null };
}

/**
 * Stores the messages whose number belongs to a client; the rest are dropped unread. A message already stored is
 * skipped, so the phone can send a batch again after a lost connection.
 */
export async function receiveSms(device: CallDevice, upload: SmsUpload): Promise<{ stored: number; skipped: number }> {
  let stored = 0;
  let skipped = 0;
  const deleteAfter = addDays(todayInDubai(), RETENTION_DAYS);
  await getDb()
    .transaction()
    .execute(async (trx) => {
      const clients = new Map<string, Awaited<ReturnType<typeof clientFor>>>();
      for (const msg of upload.messages) {
        const t = tail(msg.phone);
        if (!t) {
          skipped++;
          continue;
        }
        if (!clients.has(t)) clients.set(t, await clientFor(trx, t, device.userId));
        const client = clients.get(t);
        if (!client) {
          skipped++;
          continue;
        }
        const sentAt = new Date(msg.sentAt);
        const thread = await trx
          .insertInto("smsThreads")
          .values({ userId: device.userId, contactId: client.contactId, leadId: client.leadId, phone: msg.phone, lastMessageAt: sentAt })
          .onConflict((oc) => oc.columns(["userId", "contactId"]).doUpdateSet({ leadId: sql`coalesce(excluded.lead_id, sms_threads.lead_id)` }))
          .returning("id")
          .executeTakeFirstOrThrow();
        const row = await trx
          .insertInto("smsMessages")
          .values({ threadId: thread.id, deviceId: device.id, phoneMsgId: msg.id, direction: msg.direction, body: msg.body, sentAt, deleteAfter })
          .onConflict((oc) => oc.columns(["deviceId", "phoneMsgId"]).doNothing())
          .returning("id")
          .executeTakeFirst();
        if (!row) {
          skipped++;
          continue;
        }
        stored++;
        const inbound = msg.direction === "inbound";
        await trx
          .updateTable("smsThreads")
          .set({
            phone: msg.phone,
            messageCount: sql`message_count + 1`,
            lastMessageAt: sql`greatest(last_message_at, ${sentAt})`,
            ...(inbound
              ? { lastInboundAt: sql`greatest(coalesce(last_inbound_at, ${sentAt}), ${sentAt})` }
              : { lastOutboundAt: sql`greatest(coalesce(last_outbound_at, ${sentAt}), ${sentAt})` }),
            aiDueAt: sql`now() + make_interval(mins => ${SETTLE_MINUTES})`,
            aiAttempts: 0,
          })
          .where("id", "=", thread.id)
          .execute();
        // A text with the client is contact: it keeps the lead from going back to the pool.
        if (client.leadId) {
          await trx
            .updateTable("leads")
            .set({ lastActivityAt: sentAt })
            .where("id", "=", client.leadId)
            .where((eb) => eb.or([eb("lastActivityAt", "is", null), eb("lastActivityAt", "<", sentAt)]))
            .execute();
        }
      }
    });
  return { stored, skipped };
}

export async function reportSmsAccess(device: CallDevice, on: boolean) {
  await getDb().updateTable("callDevices").set({ smsAccess: on }).where("id", "=", device.id).execute();
}

// ---- AI -----------------------------------------------------------------------------------------------------

export const SMS_FLAGS = ["private_deal", "payment", "complaint", "promise", "pressure", "sensitive_data"] as const;
export type SmsFlagKind = (typeof SMS_FLAGS)[number];
export type SmsFlag = { kind: SmsFlagKind; note: string };

const SMS_PROMPT = `You review the text messages between a Dubai real-estate agent and a client, for the agent's manager.
Answer with a JSON object with two keys:
"summary": at most 4 short lines of plain text (no markdown): what the client wants (property, area, budget), where things stand, and the next step with any date.
"flags": a list (often empty) of {"kind", "note"} for things the manager must see. kind is one of:
- "private_deal": the agent suggests dealing outside the company (personal account, own commission, another agency, keep it from the office).
- "payment": money is asked to be paid to anyone but the developer, escrow or the company account, or payment details are discussed.
- "complaint": the client is unhappy or complains.
- "promise": the agent promises something that may be risky to promise (guaranteed returns, prices, discounts, approvals, dates).
- "pressure": the agent is rude or pushes the client unfairly.
- "sensitive_data": passport, Emirates ID, bank or card details are asked for or sent by text.
note: one short sentence saying what happened, in English. Only flag what the messages clearly show.
Write in English even if the messages are in another language.`;

const aiAnswer = z.object({
  summary: z.string().min(1).max(2000),
  flags: z
    .array(z.object({ kind: z.string(), note: z.string().max(400) }))
    .max(10)
    .catch([]),
});

/** Summarises one thread from its latest messages. */
export async function summarizeThread(threadId: string): Promise<"done" | "failed" | "skipped"> {
  const db = getDb();
  const thread = await db
    .updateTable("smsThreads")
    .set({ aiAttempts: sql`ai_attempts + 1`, aiDueAt: sql`now() + make_interval(mins => 15 * power(2, ai_attempts)::int)` })
    .where("id", "=", threadId)
    .where("aiDueAt", "is not", null)
    .where("aiAttempts", "<", MAX_ATTEMPTS)
    .returning(["id"])
    .executeTakeFirst();
  if (!thread) return "skipped";
  const messages = await db
    .selectFrom("smsMessages")
    .select(["direction", "body", "sentAt"])
    .where("threadId", "=", threadId)
    .orderBy("sentAt", "desc")
    .limit(80)
    .execute();
  if (messages.length === 0) {
    await db.updateTable("smsThreads").set({ aiDueAt: null }).where("id", "=", threadId).execute();
    return "skipped";
  }
  const text = messages
    .reverse()
    .map((m) => `[${new Date(m.sentAt).toISOString().slice(0, 16).replace("T", " ")}] ${m.direction === "inbound" ? "Client" : "Agent"}: ${m.body}`)
    .join("\n")
    .slice(-30_000);
  const answer = await askJson(SMS_PROMPT, `Messages:\n${text}`);
  const parsed = answer ? aiAnswer.safeParse(answer.data) : null;
  if (!parsed?.success) return "failed";
  const flags: SmsFlag[] = parsed.data.flags
    .filter((f): f is SmsFlag => (SMS_FLAGS as readonly string[]).includes(f.kind) && f.note.trim().length > 0)
    .map((f) => ({ kind: f.kind, note: f.note.trim() }));
  await db
    .updateTable("smsThreads")
    .set({
      summary: parsed.data.summary.replace(/\*\*|__/g, "").trim(),
      flags: JSON.stringify(flags) as unknown as Json,
      summarizedAt: new Date(),
      aiDueAt: null,
    })
    .where("id", "=", threadId)
    .execute();
  return "done";
}

/** Every 5 minutes: threads with new messages that have settled, and ones whose earlier try failed. */
export async function summarizePendingThreads(limit = 5) {
  const ai = callAiServices();
  if (!ai.groq && !ai.openai) return { done: 0, failed: 0 };
  const due = await getDb()
    .selectFrom("smsThreads")
    .select("id")
    .where("aiDueAt", "<=", sql<Date>`now()`)
    .where("aiAttempts", "<", MAX_ATTEMPTS)
    .orderBy("aiDueAt")
    .limit(limit)
    .execute();
  let done = 0;
  let failed = 0;
  for (const { id } of due) {
    const r = await summarizeThread(id);
    if (r === "done") done++;
    if (r === "failed") failed++;
  }
  return { done, failed };
}

// ---- Reading ------------------------------------------------------------------------------------------------

export type SmsThreadRow = {
  id: string;
  phone: string;
  leadId: string | null;
  clientName: string;
  agentId: string;
  agentName: string;
  lastMessageAt: string;
  lastText: string | null;
  lastDirection: string | null;
  messageCount: number;
  summary: string | null;
  flags: SmsFlag[];
  waiting: boolean;
};

export type SmsMessageRow = { id: string; direction: string; body: string; sentAt: string };

/** Threads the user may read, newest first. */
export async function listSmsThreads(
  user: CurrentUser,
  options: { leadId?: string; q?: string; flagged?: boolean; waiting?: boolean; mine?: boolean; limit?: number } = {},
): Promise<SmsThreadRow[]> {
  const q = options.q?.trim();
  const qDigits = q ? digits(q) : "";
  const waitingBefore = new Date(Date.now() - WAITING_HOURS * 3_600_000);
  const rows = await getDb()
    .selectFrom("smsThreads")
    .innerJoin("users", "users.id", "smsThreads.userId")
    .innerJoin("contacts", "contacts.id", "smsThreads.contactId")
    .select((eb) => [
      "smsThreads.id",
      "smsThreads.phone",
      "smsThreads.leadId",
      "smsThreads.lastMessageAt",
      "smsThreads.lastInboundAt",
      "smsThreads.lastOutboundAt",
      "smsThreads.messageCount",
      "smsThreads.summary",
      "smsThreads.flags",
      "contacts.fullName as clientName",
      "users.id as agentId",
      "users.fullName as agentName",
      "users.teamId as agentTeamId",
      eb
        .selectFrom("smsMessages")
        .select("body")
        .whereRef("smsMessages.threadId", "=", "smsThreads.id")
        .orderBy("sentAt", "desc")
        .limit(1)
        .as("lastText"),
      eb
        .selectFrom("smsMessages")
        .select("direction")
        .whereRef("smsMessages.threadId", "=", "smsThreads.id")
        .orderBy("sentAt", "desc")
        .limit(1)
        .as("lastDirection"),
    ])
    .$if(Boolean(options.leadId), (qb) => qb.where("smsThreads.leadId", "=", options.leadId!))
    .$if(Boolean(options.mine), (qb) => qb.where("users.id", "=", user.id))
    .$if(Boolean(options.flagged), (qb) => qb.where(sql<boolean>`jsonb_array_length(coalesce(sms_threads.flags, '[]'::jsonb)) > 0`))
    .$if(Boolean(options.waiting), (qb) =>
      qb
        .where("smsThreads.lastInboundAt", "<", waitingBefore)
        .where((eb) => eb.or([eb("smsThreads.lastOutboundAt", "is", null), eb("smsThreads.lastOutboundAt", "<", eb.ref("smsThreads.lastInboundAt"))])),
    )
    .$if(Boolean(q), (qb) =>
      qb.where((eb) => {
        const like = `%${q!.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const ors = [
          eb("contacts.fullName", "ilike", like),
          eb("smsThreads.summary", "ilike", like),
          eb.exists(eb.selectFrom("smsMessages").select("id").whereRef("smsMessages.threadId", "=", "smsThreads.id").where("body", "ilike", like)),
        ];
        if (qDigits.length >= 4) ors.push(eb(sql`regexp_replace(sms_threads.phone, '\\D', '', 'g')`, "like", `%${qDigits}%`));
        return eb.or(ors);
      }),
    )
    .$if(user.role !== "admin" && user.role !== "management", (qb) =>
      user.role === "sales_manager" && user.teamId
        ? qb.where((eb) => eb.or([eb("users.teamId", "=", user.teamId), eb("users.id", "=", user.id)]))
        : qb.where("users.id", "=", user.id),
    )
    .orderBy("smsThreads.lastMessageAt", "desc")
    .limit(options.limit ?? 100)
    .execute();
  return rows
    .filter((r) => canHear(user, r.agentId, r.agentTeamId))
    .map((r) => ({
      id: r.id,
      phone: r.phone,
      leadId: r.leadId,
      clientName: r.clientName,
      agentId: r.agentId,
      agentName: r.agentName,
      lastMessageAt: new Date(r.lastMessageAt).toISOString(),
      lastText: r.lastText,
      lastDirection: r.lastDirection,
      messageCount: r.messageCount,
      summary: r.summary,
      flags: (r.flags as unknown as SmsFlag[] | null) ?? [],
      waiting:
        r.lastInboundAt !== null &&
        new Date(r.lastInboundAt) < waitingBefore &&
        (r.lastOutboundAt === null || new Date(r.lastOutboundAt) < new Date(r.lastInboundAt)),
    }));
}

/** A thread's messages, oldest first, for someone allowed to read it; null otherwise. */
export async function smsMessagesFor(user: CurrentUser, threadId: string): Promise<SmsMessageRow[] | null> {
  const db = getDb();
  const thread = await db
    .selectFrom("smsThreads")
    .innerJoin("users", "users.id", "smsThreads.userId")
    .select(["users.id as agentId", "users.teamId as agentTeamId"])
    .where("smsThreads.id", "=", threadId)
    .executeTakeFirst();
  if (!thread || !canHear(user, thread.agentId, thread.agentTeamId)) return null;
  const rows = await db
    .selectFrom("smsMessages")
    .select(["id", "direction", "body", "sentAt"])
    .where("threadId", "=", threadId)
    .orderBy("sentAt", "desc")
    .limit(300)
    .execute();
  return rows.reverse().map((r) => ({ ...r, sentAt: new Date(r.sentAt).toISOString() }));
}

// ---- Retention ----------------------------------------------------------------------------------------------

/** Daily: messages past their keep date, then threads left with none. */
export async function purgeOldSms(): Promise<number> {
  const db = getDb();
  const gone = await db.deleteFrom("smsMessages").where("deleteAfter", "<", todayInDubai()).executeTakeFirst();
  if (Number(gone.numDeletedRows) > 0) {
    await sql`update sms_threads t set message_count = (select count(*) from sms_messages m where m.thread_id = t.id)`.execute(db);
  }
  await db
    .deleteFrom("smsThreads")
    .where((eb) => eb.not(eb.exists(eb.selectFrom("smsMessages").select("id").whereRef("smsMessages.threadId", "=", "smsThreads.id"))))
    .execute();
  return Number(gone.numDeletedRows);
}
