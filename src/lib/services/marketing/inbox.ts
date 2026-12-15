import "server-only";
import { sql } from "kysely";
import type { SocialPlatform } from "../../db-types";
import { audit, getDb, withActor, type Trx } from "../../db";
import { can, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";
import { notify } from "../../notifications";
import { providers } from "../../marketing/providers";
import {
  activityFor,
  addTag,
  assertAssignable,
  assertReach,
  insertNote,
  listNotes,
  logActivity,
  removeNote,
  removeTag,
  socialScopeWhere,
  tagsFor,
} from "./common";
import { createMarketingLeadInTrx, PLATFORM_DM_SOURCE } from "./leads";

/**
 * Social inbox: Instagram DMs, Facebook Messenger and WhatsApp in one list.
 * Inbound messages arrive through `receiveInboundMessage`, the function the Meta webhooks will call;
 * replies go out through the messaging provider (a mock today, so they are stored and marked simulated).
 */

export const INBOX_FILTERS = ["all", "unassigned", "mine", "unread", "closed"] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];

export async function listConversations(
  user: CurrentUser,
  filters: { filter: InboxFilter; platform?: SocialPlatform; agentId?: string; q?: string },
) {
  let q = getDb()
    .selectFrom("socialConversations as c")
    .innerJoin("socialContacts as sc", "sc.id", "c.socialContactId")
    .leftJoin("users as a", "a.id", "c.assignedUserId")
    .leftJoin("marketingLeads as ml", "ml.id", "sc.marketingLeadId")
    .select([
      "c.id",
      "c.platform",
      "c.status",
      "c.unreadCount",
      "c.lastMessageAt",
      "c.lastMessagePreview",
      "c.assignedUserId",
      "c.isDemo",
      "sc.displayName",
      "sc.username",
      "a.fullName as assigneeName",
      "ml.id as leadId",
      "ml.reference as leadReference",
    ])
    .where("c.deletedAt", "is", null)
    .where(socialScopeWhere(user, "c.assignedUserId"))
    .orderBy("c.lastMessageAt", (ob) => ob.desc().nullsLast())
    .limit(200);
  switch (filters.filter) {
    case "closed":
      q = q.where("c.status", "=", "closed");
      break;
    case "unassigned":
      q = q.where("c.status", "=", "open").where("c.assignedUserId", "is", null);
      break;
    case "mine":
      q = q.where("c.status", "=", "open").where("c.assignedUserId", "=", user.id);
      break;
    case "unread":
      q = q.where("c.unreadCount", ">", 0);
      break;
    default:
      q = q.where("c.status", "=", "open");
  }
  if (filters.platform) q = q.where("c.platform", "=", filters.platform);
  if (filters.agentId) q = q.where("c.assignedUserId", "=", filters.agentId);
  if (filters.q) {
    const like = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) =>
      eb.or([
        eb("sc.displayName", "ilike", like),
        eb("sc.username", "ilike", like),
        eb("c.lastMessagePreview", "ilike", like),
        eb.exists(eb.selectFrom("socialMessages as m").select("m.id").whereRef("m.conversationId", "=", "c.id").where("m.body", "ilike", like)),
      ]),
    );
  }
  return q.execute();
}

/** Counts for the filter list. */
export async function inboxCounts(user: CurrentUser) {
  const row = await getDb()
    .selectFrom("socialConversations as c")
    .select([
      sql<string>`count(*) filter (where c.status = 'open')`.as("open"),
      sql<string>`count(*) filter (where c.status = 'open' and c.assigned_user_id is null)`.as("unassigned"),
      sql<string>`count(*) filter (where c.status = 'open' and c.assigned_user_id = ${user.id})`.as("mine"),
      sql<string>`count(*) filter (where c.unread_count > 0)`.as("unread"),
      sql<string>`count(*) filter (where c.status = 'closed')`.as("closed"),
      sql<string>`count(*) filter (where c.status = 'open' and c.platform = 'instagram')`.as("instagram"),
      sql<string>`count(*) filter (where c.status = 'open' and c.platform = 'facebook')`.as("facebook"),
      sql<string>`count(*) filter (where c.status = 'open' and c.platform = 'whatsapp')`.as("whatsapp"),
    ])
    .where("c.deletedAt", "is", null)
    .where(socialScopeWhere(user, "c.assignedUserId"))
    .executeTakeFirstOrThrow();
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)])) as Record<keyof typeof row, number>;
}

/** Unread conversations for the navigation badge. */
export async function unreadConversations(user: CurrentUser): Promise<number> {
  if (!can(user, "viewMarketing")) return 0;
  const row = await getDb()
    .selectFrom("socialConversations as c")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("c.deletedAt", "is", null)
    .where("c.unreadCount", ">", 0)
    .where(socialScopeWhere(user, "c.assignedUserId"))
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

async function loadConversation(trx: Trx, id: string) {
  const conv = await trx.selectFrom("socialConversations").selectAll().where("id", "=", id).where("deletedAt", "is", null).forUpdate().executeTakeFirst();
  if (!conv) throw new DomainError("not_found");
  return conv;
}

export async function getConversation(user: CurrentUser, id: string) {
  const conv = await getDb()
    .selectFrom("socialConversations as c")
    .innerJoin("socialContacts as sc", "sc.id", "c.socialContactId")
    .leftJoin("users as a", "a.id", "c.assignedUserId")
    .select([
      "c.id",
      "c.platform",
      "c.status",
      "c.unreadCount",
      "c.assignedUserId",
      "c.lastInboundAt",
      "c.createdAt",
      "c.isDemo",
      "c.externalThreadId",
      "sc.id as contactId",
      "sc.displayName",
      "sc.username",
      "sc.profileUrl",
      "sc.phone",
      "sc.phoneVerified",
      "sc.marketingLeadId",
      "a.fullName as assigneeName",
    ])
    .where("c.id", "=", id)
    .where("c.deletedAt", "is", null)
    .executeTakeFirst();
  if (!conv) return null;
  await assertReach(user, conv.assignedUserId);
  const [messages, notes, tags, activity, lead] = await Promise.all([
    getDb()
      .selectFrom("socialMessages as m")
      .leftJoin("users", "users.id", "m.sentBy")
      .select(["m.id", "m.direction", "m.body", "m.delivery", "m.sentAt", "m.error", "users.fullName as senderName"])
      .where("m.conversationId", "=", id)
      .orderBy("m.sentAt")
      .execute(),
    listNotes("conversation", id),
    tagsFor("conversation", [id]),
    activityFor("conversation", id, 30),
    conv.marketingLeadId
      ? getDb()
          .selectFrom("marketingLeads as l")
          .leftJoin("users as a", "a.id", "l.assignedUserId")
          .select(["l.id", "l.reference", "l.fullName", "l.status", "l.priority", "l.budgetMax", "l.interestedProperty", "l.nextFollowUpAt", "a.fullName as assigneeName"])
          .where("l.id", "=", conv.marketingLeadId)
          .where("l.deletedAt", "is", null)
          .executeTakeFirst()
      : Promise.resolve(undefined),
  ]);
  // Other platforms the same person wrote from (linked through the lead).
  const otherAccounts = conv.marketingLeadId
    ? await getDb()
        .selectFrom("socialContacts")
        .select(["id", "platform", "displayName", "username"])
        .where("marketingLeadId", "=", conv.marketingLeadId)
        .where("id", "<>", conv.contactId)
        .where("deletedAt", "is", null)
        .execute()
    : [];
  return { ...conv, messages, notes, tags, activity, lead: lead ?? null, otherAccounts };
}

async function touchLeadContact(trx: Trx, leadId: string | null) {
  if (!leadId) return;
  await trx.updateTable("marketingLeads").set({ lastContactAt: sql`now()` }).where("id", "=", leadId).execute();
  await trx.updateTable("marketingLeads").set({ status: "contacted" }).where("id", "=", leadId).where("status", "=", "new").execute();
}

/** Sends a reply. With the mock provider the message is stored and marked "simulated": nothing reaches the platform. */
export async function sendReply(user: CurrentUser, conversationId: string, body: string) {
  const text = body.trim();
  if (!text) throw new DomainError("invalid_input");
  if (text.length > 4096) throw new DomainError("invalid_input");
  return withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    if (conv.status === "closed") throw new DomainError("conversation_closed");
    const contact = await trx.selectFrom("socialContacts").select(["externalUserId", "marketingLeadId"]).where("id", "=", conv.socialContactId).executeTakeFirstOrThrow();
    const result = await providers().messaging(conv.platform).sendMessage({ externalThreadId: conv.externalThreadId, recipientExternalId: contact.externalUserId, body: text });
    const message = await trx
      .insertInto("socialMessages")
      .values({
        conversationId,
        direction: "outbound",
        body: text,
        delivery: result.ok ? result.delivery : "failed",
        error: result.ok ? null : result.error,
        externalMessageId: result.ok ? result.externalMessageId : null,
        sentBy: user.id,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    // Replying to an unassigned conversation takes it.
    const takeIt = conv.assignedUserId === null && ["agent", "sales_manager", "marketing_agent", "marketing_manager"].includes(user.role);
    await trx
      .updateTable("socialConversations")
      .set({
        lastMessageAt: sql`now()`,
        lastMessagePreview: text.slice(0, 160),
        unreadCount: 0,
        updatedBy: user.id,
        ...(takeIt ? { assignedUserId: user.id } : {}),
      })
      .where("id", "=", conversationId)
      .execute();
    if (takeIt) await logActivity(trx, user, "conversation", conversationId, "assigned", { to: user.fullName, reason: "reply" });
    await logActivity(trx, user, "conversation", conversationId, "message_sent", { messageId: message.id, simulated: result.ok && result.delivery === "simulated" });
    if (result.ok) await touchLeadContact(trx, contact.marketingLeadId);
    return message.id;
  });
}

export type InboundEvent = {
  platform: SocialPlatform;
  /** The sender's id on the platform (IGSID, PSID, WhatsApp wa_id). */
  externalUserId: string;
  displayName: string;
  username?: string | null;
  /** WhatsApp only. Never treated as verified. */
  phone?: string | null;
  body: string;
  externalMessageId?: string | null;
  webhookEventId?: string | null;
  sentAt?: Date;
  isDemo?: boolean;
};

/**
 * Stores one inbound message: finds or creates the sender and their conversation, reopens it if closed,
 * and assigns it round robin when Marketing settings say so. Safe to call twice for the same message id.
 * The Meta webhook handlers will call this; today only the "Simulate" tools do.
 */
export async function receiveInboundMessage(trx: Trx, event: InboundEvent): Promise<{ conversationId: string; duplicate: boolean }> {
  const body = event.body.trim().slice(0, 4096);
  if (!body) throw new DomainError("invalid_input");
  if (event.externalMessageId) {
    const seen = await trx
      .selectFrom("socialMessages")
      .select("conversationId")
      .where("externalMessageId", "=", event.externalMessageId)
      .executeTakeFirst();
    if (seen) return { conversationId: seen.conversationId, duplicate: true };
  }
  let contact = await trx
    .selectFrom("socialContacts")
    .select(["id"])
    .where("platform", "=", event.platform)
    .where("externalUserId", "=", event.externalUserId)
    .executeTakeFirst();
  contact ??= await trx
    .insertInto("socialContacts")
    .values({
      platform: event.platform,
      externalUserId: event.externalUserId,
      displayName: event.displayName.slice(0, 120),
      username: event.username ?? null,
      phone: event.platform === "whatsapp" ? (event.phone ?? null) : null,
      phoneVerified: false,
      isDemo: event.isDemo ?? false,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  let conv = await trx
    .selectFrom("socialConversations")
    .select(["id", "status", "assignedUserId"])
    .where("socialContactId", "=", contact.id)
    .where("deletedAt", "is", null)
    .orderBy("createdAt", "desc")
    .executeTakeFirst();
  const account = await trx
    .selectFrom("socialAccounts")
    .select("id")
    .where("platform", "=", event.platform)
    .where("provider", "in", ["instagram_messaging", "facebook_graph", "whatsapp_cloud"])
    .executeTakeFirst();
  let created = false;
  if (!conv) {
    conv = await trx
      .insertInto("socialConversations")
      .values({ platform: event.platform, socialContactId: contact.id, socialAccountId: account?.id ?? null, isDemo: event.isDemo ?? false })
      .returning(["id", "status", "assignedUserId"])
      .executeTakeFirstOrThrow();
    created = true;
  }
  const sentAt = event.sentAt ?? new Date();
  await trx
    .insertInto("socialMessages")
    .values({
      conversationId: conv.id,
      direction: "inbound",
      body,
      delivery: "received",
      externalMessageId: event.externalMessageId ?? null,
      webhookEventId: event.webhookEventId ?? null,
      sentAt,
    })
    .execute();
  await trx
    .updateTable("socialConversations")
    .set((eb) => ({
      unreadCount: eb("unreadCount", "+", 1),
      lastMessageAt: sentAt,
      lastInboundAt: sentAt,
      lastMessagePreview: body.slice(0, 160),
      status: "open",
      closedAt: null,
    }))
    .where("id", "=", conv.id)
    .execute();
  if (conv.status === "closed") await logActivity(trx, null, "conversation", conv.id, "reopened", { reason: "new_message" });
  if (created) await logActivity(trx, null, "conversation", conv.id, "created", { platform: event.platform });
  if (!conv.assignedUserId) await autoAssign(trx, conv.id, event.platform);
  return { conversationId: conv.id, duplicate: false };
}

/** Round robin among the platform's active agent assignments, when switched on in settings. */
async function autoAssign(trx: Trx, conversationId: string, platform: SocialPlatform) {
  const settings = await trx.selectFrom("marketingSettings").select("autoAssignConversations").where("id", "=", 1).executeTakeFirst();
  if (!settings?.autoAssignConversations) return;
  const next = await trx
    .selectFrom("agentAssignments as aa")
    .innerJoin("users", "users.id", "aa.userId")
    .select(["aa.id", "aa.userId", "users.fullName"])
    .where("aa.platform", "=", platform)
    .where("aa.isActive", "=", true)
    .where("users.isActive", "=", true)
    .orderBy("aa.lastAssignedAt", (ob) => ob.asc().nullsFirst())
    .orderBy("users.fullName")
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (!next) return;
  await trx.updateTable("socialConversations").set({ assignedUserId: next.userId }).where("id", "=", conversationId).execute();
  await trx.updateTable("agentAssignments").set({ lastAssignedAt: sql`now()` }).where("id", "=", next.id).execute();
  await logActivity(trx, null, "conversation", conversationId, "assigned", { to: next.fullName, reason: "auto" });
}

/**
 * Assign, reassign, transfer or release a conversation (`assigneeId` null = back to unassigned).
 * Managers assign within their reach. Anyone else may take an unassigned conversation, and hand their own
 * to a colleague or back to the queue.
 */
export async function assignConversation(user: CurrentUser, conversationId: string, assigneeId: string | null) {
  await withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    if (conv.assignedUserId === assigneeId) return;
    let target: { id: string; fullName: string } | null = null;
    if (can(user, "assignSocial")) {
      if (assigneeId) target = await assertAssignable(trx, user, assigneeId);
    } else {
      const taking = conv.assignedUserId === null && assigneeId === user.id;
      const handingOn = conv.assignedUserId === user.id;
      if (!taking && !handingOn) throw new DomainError("forbidden");
      if (assigneeId) {
        target = await trx
          .selectFrom("users")
          .select(["id", "fullName"])
          .where("id", "=", assigneeId)
          .where("isActive", "=", true)
          .where("role", "in", ["agent", "sales_manager", "marketing_agent", "marketing_manager"])
          .executeTakeFirst() ?? null;
        if (!target) throw new DomainError("invalid_reference");
      }
    }
    await trx.updateTable("socialConversations").set({ assignedUserId: assigneeId, updatedBy: user.id }).where("id", "=", conversationId).execute();
    const reason = conv.assignedUserId === null ? "assigned" : assigneeId === null ? "released" : conv.assignedUserId === user.id ? "transferred" : "reassigned";
    await logActivity(trx, user, "conversation", conversationId, reason, { to: target?.fullName ?? null });
    await audit(trx, user, "update", "social_conversation", conversationId, { old: { assignedUserId: conv.assignedUserId }, new: { assignedUserId: assigneeId } });
    if (target && target.id !== user.id) {
      const contact = await trx.selectFrom("socialContacts").select("displayName").where("id", "=", conv.socialContactId).executeTakeFirstOrThrow();
      await notify(trx, [
        {
          userId: target.id,
          kind: "lead_assigned",
          params: { name: contact.displayName, source: conv.platform === "whatsapp" ? "whatsapp" : "meta_ads", enquiry: conv.lastMessagePreview ?? "" },
          link: `/marketing/inbox?c=${conversationId}`,
          dedupeKey: `conversation:${conversationId}:${target.id}:${Date.now()}`,
        },
      ]);
    }
  });
}

export async function setConversationRead(user: CurrentUser, conversationId: string, read: boolean) {
  await withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    await trx.updateTable("socialConversations").set({ unreadCount: read ? 0 : Math.max(1, conv.unreadCount) }).where("id", "=", conversationId).execute();
  });
}

export async function setConversationStatus(user: CurrentUser, conversationId: string, status: "open" | "closed") {
  await withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    if (conv.status === status) return;
    await trx
      .updateTable("socialConversations")
      .set({ status, closedAt: status === "closed" ? sql`now()` : null, unreadCount: status === "closed" ? 0 : conv.unreadCount, updatedBy: user.id })
      .where("id", "=", conversationId)
      .execute();
    await logActivity(trx, user, "conversation", conversationId, status === "closed" ? "closed" : "reopened");
  });
}

export async function addConversationNote(user: CurrentUser, conversationId: string, body: string) {
  await withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    await insertNote(trx, user, "conversation", conversationId, body);
  });
}

export async function removeConversationNote(user: CurrentUser, noteId: string) {
  await withActor(user, async (trx) => {
    const note = await trx.selectFrom("internalNotes").select("entityId").where("id", "=", noteId).executeTakeFirst();
    if (!note) throw new DomainError("not_found");
    const conv = await loadConversation(trx, note.entityId);
    await assertReach(user, conv.assignedUserId);
    await removeNote(trx, user, noteId);
  });
}

export async function tagConversation(user: CurrentUser, conversationId: string, change: { add?: string; removeId?: string }) {
  await withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    if (change.add) await addTag(trx, user, "conversation", conversationId, change.add);
    if (change.removeId) await removeTag(trx, user, "conversation", conversationId, change.removeId);
  });
}

/** Creates a marketing lead from the sender of a conversation and links them. */
export async function createLeadFromConversation(user: CurrentUser, conversationId: string): Promise<string> {
  return withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    const contact = await trx.selectFrom("socialContacts").selectAll().where("id", "=", conv.socialContactId).executeTakeFirstOrThrow();
    if (contact.marketingLeadId) throw new DomainError("duplicate");
    const firstMessage = await trx
      .selectFrom("socialMessages")
      .select("body")
      .where("conversationId", "=", conversationId)
      .where("direction", "=", "inbound")
      .orderBy("sentAt")
      .executeTakeFirst();
    const leadId = await createMarketingLeadInTrx(trx, user, {
      fullName: contact.displayName,
      phone: contact.phone ?? undefined,
      instagramUsername: contact.platform === "instagram" ? (contact.username ?? undefined) : undefined,
      facebookProfile: contact.platform === "facebook" ? (contact.profileUrl ?? contact.username ?? undefined) : undefined,
      source: PLATFORM_DM_SOURCE[contact.platform],
      assignedUserId: conv.assignedUserId ?? undefined,
      note: firstMessage?.body,
      isDemo: contact.isDemo,
    });
    await trx.updateTable("socialContacts").set({ marketingLeadId: leadId, updatedBy: user.id }).where("id", "=", contact.id).execute();
    await logActivity(trx, user, "conversation", conversationId, "lead_created", { leadId });
    return leadId;
  });
}

/** Links the sender to an existing lead, so one customer can have several social accounts. */
export async function linkConversationToLead(user: CurrentUser, conversationId: string, leadReference: string) {
  await withActor(user, async (trx) => {
    const conv = await loadConversation(trx, conversationId);
    await assertReach(user, conv.assignedUserId);
    const lead = await trx
      .selectFrom("marketingLeads")
      .select(["id", "assignedUserId", "reference"])
      .where("reference", "=", leadReference.trim().toUpperCase())
      .where("deletedAt", "is", null)
      .executeTakeFirst();
    if (!lead) throw new DomainError("not_found");
    await assertReach(user, lead.assignedUserId);
    await trx.updateTable("socialContacts").set({ marketingLeadId: lead.id, updatedBy: user.id }).where("id", "=", conv.socialContactId).execute();
    await logActivity(trx, user, "conversation", conversationId, "linked_to_lead", { leadId: lead.id, reference: lead.reference });
    await logActivity(trx, user, "lead", lead.id, "social_account_linked", { platform: conv.platform });
  });
}

/** Demo tool: a customer message arrives (on an existing conversation, or from a new sender). Nothing is fetched from Meta. */
export async function simulateInbound(
  user: CurrentUser,
  input: { conversationId?: string; platform?: SocialPlatform; name?: string; body: string },
): Promise<string> {
  if (!can(user, "simulateSocialEvents")) throw new DomainError("forbidden");
  return withActor(user, async (trx) => {
    let event: InboundEvent;
    if (input.conversationId) {
      const conv = await loadConversation(trx, input.conversationId);
      const contact = await trx.selectFrom("socialContacts").selectAll().where("id", "=", conv.socialContactId).executeTakeFirstOrThrow();
      event = {
        platform: conv.platform,
        externalUserId: contact.externalUserId ?? `demo_${contact.id}`,
        displayName: contact.displayName,
        body: input.body,
        isDemo: true,
      };
      if (!contact.externalUserId) await trx.updateTable("socialContacts").set({ externalUserId: event.externalUserId }).where("id", "=", contact.id).execute();
    } else {
      if (!input.platform || !input.name?.trim()) throw new DomainError("invalid_input");
      event = {
        platform: input.platform,
        externalUserId: `demo_${crypto.randomUUID()}`,
        displayName: input.name.trim(),
        username: input.platform === "whatsapp" ? null : input.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "."),
        body: input.body,
        isDemo: true,
      };
    }
    const { conversationId } = await receiveInboundMessage(trx, event);
    await logActivity(trx, user, "conversation", conversationId, "simulated_inbound");
    return conversationId;
  });
}
