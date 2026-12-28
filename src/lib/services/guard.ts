import "server-only";
import { sql } from "kysely";
import { getDb } from "../db";
import type { Json } from "../db-types";
import type { CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { conversationLines, reviewConversation, reviewFlags, type GuardFlag } from "./ai-review";
import { callAiServices } from "./call-ai";
import { canHear } from "./calls";
import { mockLocationDays, viewingChecks } from "./location";

/**
 * Guard: everything a manager should look at in one list. The AI flags calls (from their transcripts), text
 * conversations and WhatsApp chats; location adds viewings with no visit near the property and fake-location apps.
 * A manager marks an item reviewed; a conversation flagged again after that shows again.
 */

const MAX_ATTEMPTS = 6;
/** Calls older than this are not checked by the background job (only new ones from now on). */
const CALL_FLAG_DAYS = 30;

const aiOn = () => {
  const ai = callAiServices();
  return ai.groq || ai.openai;
};

// ---- Background jobs ----------------------------------------------------------------------------------------

/** WhatsApp chats with new messages that have been quiet for a few minutes: a summary and flags. */
export async function reviewPendingChats(limit = 5) {
  if (!aiOn()) return { done: 0, failed: 0 };
  const db = getDb();
  const due = await db
    .selectFrom("waConversations")
    .select("id")
    .where("aiDueAt", "<=", sql<Date>`now()`)
    .where("aiAttempts", "<", MAX_ATTEMPTS)
    .orderBy("aiDueAt")
    .limit(limit)
    .execute();
  let done = 0;
  let failed = 0;
  for (const { id } of due) {
    await db
      .updateTable("waConversations")
      .set({ aiAttempts: sql`ai_attempts + 1`, aiDueAt: sql`now() + make_interval(mins => 15 * power(2, ai_attempts)::int)` })
      .where("id", "=", id)
      .execute();
    const messages = await db
      .selectFrom("waMessages")
      .select(["direction", "body", "createdAt"])
      .where("conversationId", "=", id)
      .where("status", "!=", "failed")
      .orderBy("createdAt", "desc")
      .limit(80)
      .execute();
    if (messages.length === 0) {
      await db.updateTable("waConversations").set({ aiDueAt: null }).where("id", "=", id).execute();
      continue;
    }
    const review = await reviewConversation("whatsapp", conversationLines(messages.reverse().map((m) => ({ ...m, at: m.createdAt }))));
    if (!review) {
      failed++;
      continue;
    }
    await db
      .updateTable("waConversations")
      .set({ summary: review.summary, flags: JSON.stringify(review.flags) as unknown as Json, summarizedAt: new Date(), aiDueAt: null })
      .where("id", "=", id)
      .execute();
    done++;
  }
  return { done, failed };
}

/** Recorded calls with a transcript and no Guard check yet (from the last 30 days). */
export async function flagPendingCalls(limit = 5) {
  if (!aiOn()) return { done: 0, failed: 0 };
  const db = getDb();
  const due = await db
    .selectFrom("callRecordings")
    .select(["id", "transcript"])
    .where("transcript", "is not", null)
    .where("flagsCheckedAt", "is", null)
    .where("createdAt", ">=", new Date(Date.now() - CALL_FLAG_DAYS * 86_400_000))
    // Newest first, so today's calls are checked within minutes even while older ones wait.
    .orderBy("createdAt", "desc")
    .limit(limit)
    .execute();
  let done = 0;
  let failed = 0;
  for (const c of due) {
    const flags = await reviewFlags("call", c.transcript!);
    // Checked either way: a call the AI could not read is not tried again and again.
    await db
      .updateTable("callRecordings")
      .set({ flagsCheckedAt: new Date(), ...(flags ? { aiFlags: JSON.stringify(flags) as unknown as Json } : {}) })
      .where("id", "=", c.id)
      .execute();
    if (flags) done++;
    else failed++;
  }
  return { done, failed };
}

// ---- The Guard list -----------------------------------------------------------------------------------------

export type GuardSource = "call" | "sms" | "whatsapp" | "viewing" | "location";
export type GuardItem = {
  source: GuardSource;
  id: string;
  at: string;
  agentId: string | null;
  agentName: string | null;
  clientName: string | null;
  leadId: string | null;
  flags: GuardFlag[];
  /** For viewings and location: what is wrong, as a key the page words. */
  issue?: "not_visited" | "no_location" | "mock_location";
  detail?: string;
  href: string;
  reviewed: boolean;
};

export function canSeeGuard(user: CurrentUser) {
  return user.role === "admin" || user.role === "management" || user.role === "sales_manager";
}

const flagList = (v: unknown) => ((v as GuardFlag[] | null) ?? []).filter((f) => f && typeof f.kind === "string");

/** Everything flagged in the last `days` days that this manager may see, newest first. */
export async function guardItems(user: CurrentUser, locale: string, days = 30): Promise<GuardItem[]> {
  if (!canSeeGuard(user)) throw new DomainError("forbidden");
  const db = getDb();
  const from = new Date(Date.now() - days * 86_400_000);
  const reviews = await db.selectFrom("guardReviews").select(["source", "sourceId", "reviewedAt"]).where("reviewedAt", ">=", from).execute();
  const reviewedAt = (source: string, id: string) => reviews.find((r) => r.source === source && r.sourceId === id)?.reviewedAt ?? null;
  const items: GuardItem[] = [];

  const calls = await db
    .selectFrom("callRecordings")
    .innerJoin("users", "users.id", "callRecordings.userId")
    .leftJoin("leads", "leads.id", "callRecordings.leadId")
    .leftJoin("contacts", "contacts.id", "leads.contactId")
    .select(["callRecordings.id", "callRecordings.startedAt", "callRecordings.aiFlags", "callRecordings.leadId", "users.id as agentId", "users.fullName as agentName", "users.teamId", "contacts.fullName as clientName"])
    .where(sql<boolean>`jsonb_array_length(coalesce(call_recordings.ai_flags, '[]'::jsonb)) > 0`)
    .where("callRecordings.startedAt", ">=", from)
    .execute();
  for (const c of calls) {
    if (!canHear(user, c.agentId, c.teamId)) continue;
    items.push({
      source: "call",
      id: c.id,
      at: new Date(c.startedAt).toISOString(),
      agentId: c.agentId,
      agentName: c.agentName,
      clientName: c.clientName,
      leadId: c.leadId,
      flags: flagList(c.aiFlags),
      href: `/${locale}/calls?c=${c.id}`,
      reviewed: reviewedAt("call", c.id) !== null,
    });
  }

  const texts = await db
    .selectFrom("smsThreads")
    .innerJoin("users", "users.id", "smsThreads.userId")
    .innerJoin("contacts", "contacts.id", "smsThreads.contactId")
    .select(["smsThreads.id", "smsThreads.summarizedAt", "smsThreads.lastMessageAt", "smsThreads.flags", "smsThreads.leadId", "users.id as agentId", "users.fullName as agentName", "users.teamId", "contacts.fullName as clientName"])
    .where(sql<boolean>`jsonb_array_length(coalesce(sms_threads.flags, '[]'::jsonb)) > 0`)
    .where("smsThreads.lastMessageAt", ">=", from)
    .execute();
  for (const t of texts) {
    if (!canHear(user, t.agentId, t.teamId)) continue;
    const seen = reviewedAt("sms", t.id);
    items.push({
      source: "sms",
      id: t.id,
      at: new Date(t.lastMessageAt).toISOString(),
      agentId: t.agentId,
      agentName: t.agentName,
      clientName: t.clientName,
      leadId: t.leadId,
      flags: flagList(t.flags),
      href: `/${locale}/calls/texts?t=${t.id}`,
      reviewed: seen !== null && (!t.summarizedAt || new Date(seen) >= new Date(t.summarizedAt)),
    });
  }

  const chats = await db
    .selectFrom("waConversations")
    .leftJoin("leads", "leads.id", "waConversations.leadId")
    .leftJoin("contacts", "contacts.id", "leads.contactId")
    .leftJoin("users", "users.id", "leads.ownerUserId")
    .select([
      "waConversations.id",
      "waConversations.summarizedAt",
      "waConversations.lastMessageAt",
      "waConversations.flags",
      "waConversations.leadId",
      "waConversations.profileName",
      "users.id as agentId",
      "users.fullName as agentName",
      "users.teamId",
      "contacts.fullName as clientName",
    ])
    .where(sql<boolean>`jsonb_array_length(coalesce(wa_conversations.flags, '[]'::jsonb)) > 0`)
    .where("waConversations.lastMessageAt", ">=", from)
    .execute();
  for (const w of chats) {
    // A chat with no agent yet is the Sales Director's: management and admins see it.
    if (w.agentId ? !canHear(user, w.agentId, w.teamId) : user.role === "sales_manager") continue;
    const seen = reviewedAt("whatsapp", w.id);
    items.push({
      source: "whatsapp",
      id: w.id,
      at: new Date(w.lastMessageAt ?? Date.now()).toISOString(),
      agentId: w.agentId,
      agentName: w.agentName,
      clientName: w.clientName ?? w.profileName,
      leadId: w.leadId,
      flags: flagList(w.flags),
      href: `/${locale}/whatsapp?c=${w.id}`,
      reviewed: seen !== null && (!w.summarizedAt || new Date(seen) >= new Date(w.summarizedAt)),
    });
  }

  for (const v of await viewingChecks(user, from, new Date())) {
    if (v.status !== "not_visited" && v.status !== "no_location") continue;
    items.push({
      source: "viewing",
      id: v.activityId,
      at: v.at,
      agentId: v.agentId,
      agentName: v.agentName,
      clientName: v.clientName,
      leadId: v.leadId,
      flags: [],
      issue: v.status,
      detail: [v.listingRef, v.nearestM !== null ? `${v.nearestM >= 1000 ? `${(v.nearestM / 1000).toFixed(1)} km` : `${v.nearestM} m`}` : null].filter(Boolean).join(" · "),
      href: `/${locale}/calls/location?agent=${v.agentId}&day=${v.at.slice(0, 10)}`,
      reviewed: reviewedAt("viewing", v.activityId) !== null,
    });
  }

  for (const d of await mockLocationDays(user, from)) {
    const id = `${d.userId}:${d.day}`;
    items.push({
      source: "location",
      id,
      at: `${d.day}T12:00:00.000Z`,
      agentId: d.userId,
      agentName: d.agentName,
      clientName: null,
      leadId: null,
      flags: [],
      issue: "mock_location",
      detail: String(d.points),
      href: `/${locale}/calls/location?agent=${d.userId}&day=${d.day}`,
      reviewed: reviewedAt("location", id) !== null,
    });
  }

  return items.sort((a, b) => b.at.localeCompare(a.at));
}

/** A manager has looked at an item. */
export async function markReviewed(user: CurrentUser, source: GuardSource, id: string) {
  if (!canSeeGuard(user)) throw new DomainError("forbidden");
  await getDb()
    .insertInto("guardReviews")
    .values({ source, sourceId: id, reviewedBy: user.id })
    .onConflict((oc) => oc.columns(["source", "sourceId"]).doUpdateSet({ reviewedBy: user.id, reviewedAt: new Date() }))
    .execute();
}

/** For the sidebar badge: flagged items not yet reviewed. */
export async function unreviewedCount(user: CurrentUser) {
  if (!canSeeGuard(user)) return 0;
  return (await guardItems(user, "en")).filter((i) => !i.reviewed).length;
}
