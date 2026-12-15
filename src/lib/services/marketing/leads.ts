import "server-only";
import { sql } from "kysely";
import type { LeadType, MarketingLeadStatus, MarketingPriority, PurchaseTimeline, SocialPlatform } from "../../db-types";
import { audit, getDb, withActor, type Trx } from "../../db";
import { can, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";
import { notify } from "../../notifications";
import { intakeLead } from "../lead-intake";
import { setLeadOwner } from "../leads";
import {
  activityFor,
  addTag,
  assertAssignable,
  assertReach,
  insertNote,
  listNotes,
  logActivity,
  phoneDigits,
  removeNote,
  removeTag,
  socialScopeWhere,
  tagsFor,
} from "./common";

/**
 * Social leads: people who wrote to us or filled a Meta lead form, before they become sales leads.
 * A qualified social lead is converted into a CRM lead (the sales pipeline), keeping the link both ways.
 * This is the "booking opportunity" step of the brief, adapted to sales brokerage.
 */

export const MARKETING_LEAD_SOURCES = ["instagram_dm", "instagram_lead_ads", "facebook_messenger", "facebook_lead_ads", "whatsapp", "manual"] as const;
export type MarketingLeadSource = (typeof MARKETING_LEAD_SOURCES)[number];
export const MARKETING_LEAD_STATUSES = [
  "new",
  "contacted",
  "qualified",
  "follow_up",
  "viewing_scheduled",
  "negotiation",
  "converted",
  "lost",
] as const satisfies readonly MarketingLeadStatus[];
export const MARKETING_PRIORITIES = ["low", "medium", "high", "urgent"] as const satisfies readonly MarketingPriority[];
export const PURCHASE_TIMELINES = ["immediately", "within_3_months", "within_6_months", "within_12_months", "browsing"] as const satisfies readonly PurchaseTimeline[];

export const PLATFORM_DM_SOURCE: Record<SocialPlatform, MarketingLeadSource> = {
  instagram: "instagram_dm",
  facebook: "facebook_messenger",
  whatsapp: "whatsapp",
};

/** Statuses from which a lead can be handed to sales. */
export const CONVERTIBLE: MarketingLeadStatus[] = ["qualified", "follow_up", "viewing_scheduled", "negotiation"];

const ASSIGNABLE_ROLES = ["agent", "sales_manager", "marketing_agent", "marketing_manager"] as const;

export type MarketingLeadInput = {
  fullName: string;
  phone?: string;
  email?: string;
  instagramUsername?: string;
  facebookProfile?: string;
  source: MarketingLeadSource;
  campaignId?: string;
  listingId?: string;
  projectId?: string;
  interestedProperty?: string;
  propertyLocation?: string;
  budgetMin?: number;
  budgetMax?: number;
  bedrooms?: number;
  timeline?: PurchaseTimeline;
  priority?: MarketingPriority;
  assignedUserId?: string;
  nextFollowUpAt?: string;
  followUpNote?: string;
};

function clean(v: string | undefined | null) {
  const t = v?.trim();
  return t ? t : null;
}

function handle(v: string | undefined | null) {
  const t = clean(v);
  return t ? t.replace(/^@/, "") : null;
}

function leadValues(input: Partial<MarketingLeadInput>) {
  if (input.budgetMin !== undefined && input.budgetMax !== undefined && input.budgetMax < input.budgetMin) throw new DomainError("invalid_input", "budget");
  return {
    fullName: input.fullName?.trim(),
    phone: clean(input.phone),
    email: clean(input.email)?.toLowerCase() ?? null,
    instagramUsername: handle(input.instagramUsername),
    facebookProfile: clean(input.facebookProfile),
    campaignId: input.campaignId ?? null,
    listingId: input.listingId ?? null,
    projectId: input.projectId ?? null,
    interestedProperty: clean(input.interestedProperty),
    propertyLocation: clean(input.propertyLocation),
    budgetMin: input.budgetMin === undefined ? null : String(input.budgetMin),
    budgetMax: input.budgetMax === undefined ? null : String(input.budgetMax),
    bedrooms: input.bedrooms ?? null,
    timeline: input.timeline ?? null,
    nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null,
    followUpNote: clean(input.followUpNote),
  };
}

export type LeadListFilters = {
  q?: string;
  status?: MarketingLeadStatus;
  source?: MarketingLeadSource;
  agentId?: string;
  priority?: MarketingPriority;
  /** "due": follow-up date reached; "unassigned": nobody yet. */
  view?: "due" | "unassigned" | "mine";
  includeClosed?: boolean;
};

export async function listMarketingLeads(user: CurrentUser, f: LeadListFilters) {
  let q = getDb()
    .selectFrom("marketingLeads as l")
    .leftJoin("users as a", "a.id", "l.assignedUserId")
    .leftJoin("marketingCampaigns as c", "c.id", "l.campaignId")
    .select([
      "l.id",
      "l.reference",
      "l.fullName",
      "l.phone",
      "l.email",
      "l.instagramUsername",
      "l.source",
      "l.status",
      "l.priority",
      "l.budgetMax",
      "l.interestedProperty",
      "l.propertyLocation",
      "l.createdAt",
      "l.lastContactAt",
      "l.nextFollowUpAt",
      "l.assignedUserId",
      "l.isDemo",
      "a.fullName as assigneeName",
      "c.name as campaignName",
    ])
    .where("l.deletedAt", "is", null)
    .where(socialScopeWhere(user, "l.assignedUserId"))
    .orderBy("l.createdAt", "desc")
    .limit(300);
  if (f.status) q = q.where("l.status", "=", f.status);
  else if (!f.includeClosed) q = q.where("l.status", "not in", ["converted", "lost"]);
  if (f.source) q = q.where("l.source", "=", f.source);
  if (f.agentId) q = q.where("l.assignedUserId", "=", f.agentId);
  if (f.priority) q = q.where("l.priority", "=", f.priority);
  if (f.view === "due") q = q.where("l.nextFollowUpAt", "<=", new Date());
  if (f.view === "unassigned") q = q.where("l.assignedUserId", "is", null);
  if (f.view === "mine") q = q.where("l.assignedUserId", "=", user.id);
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, "\\$&")}%`;
    const digits = phoneDigits(f.q);
    q = q.where((eb) =>
      eb.or([
        eb("l.fullName", "ilike", like),
        eb("l.reference", "ilike", like),
        eb("l.email", "ilike", like),
        eb("l.instagramUsername", "ilike", like),
        eb("l.facebookProfile", "ilike", like),
        eb("l.interestedProperty", "ilike", like),
        ...(digits.length >= 4 ? [eb(sql`regexp_replace(coalesce(l.phone, ''), '\\D', '', 'g')`, "like", `%${digits}%`)] : []),
      ]),
    );
  }
  return q.execute();
}

/** Counts for the lead list header, within the user's reach. */
export async function marketingLeadCounts(user: CurrentUser) {
  const row = await getDb()
    .selectFrom("marketingLeads as l")
    .select([
      sql<string>`count(*) filter (where l.status not in ('converted','lost'))`.as("open"),
      sql<string>`count(*) filter (where l.status = 'new')`.as("new"),
      sql<string>`count(*) filter (where l.assigned_user_id is null and l.status not in ('converted','lost'))`.as("unassigned"),
      sql<string>`count(*) filter (where l.next_follow_up_at <= now() and l.status not in ('converted','lost'))`.as("due"),
      sql<string>`count(*) filter (where l.status = 'converted')`.as("converted"),
    ])
    .where("l.deletedAt", "is", null)
    .where(socialScopeWhere(user, "l.assignedUserId"))
    .executeTakeFirstOrThrow();
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)])) as Record<keyof typeof row, number>;
}

export async function getMarketingLead(user: CurrentUser, id: string) {
  const lead = await getDb()
    .selectFrom("marketingLeads as l")
    .leftJoin("users as a", "a.id", "l.assignedUserId")
    .leftJoin("users as cb", "cb.id", "l.createdBy")
    .leftJoin("marketingCampaigns as c", "c.id", "l.campaignId")
    .leftJoin("listings as li", "li.id", "l.listingId")
    .leftJoin("projects as p", "p.id", "l.projectId")
    .leftJoin("leads as crm", "crm.id", "l.convertedLeadId")
    .selectAll("l")
    .select([
      "a.fullName as assigneeName",
      "cb.fullName as createdByName",
      "c.name as campaignName",
      "c.reference as campaignReference",
      "li.reference as listingReference",
      "li.titleEn as listingTitle",
      "p.name as projectName",
      "crm.status as crmStatus",
    ])
    .where("l.id", "=", id)
    .where("l.deletedAt", "is", null)
    .executeTakeFirst();
  if (!lead) return null;
  await assertReach(user, lead.assignedUserId);
  const [accounts, conversations, notes, tags, activity, assignments, duplicates] = await Promise.all([
    getDb()
      .selectFrom("socialContacts")
      .select(["id", "platform", "displayName", "username", "phone", "phoneVerified"])
      .where("marketingLeadId", "=", id)
      .where("deletedAt", "is", null)
      .execute(),
    getDb()
      .selectFrom("socialConversations as c")
      .innerJoin("socialContacts as sc", "sc.id", "c.socialContactId")
      .select(["c.id", "c.platform", "c.status", "c.lastMessageAt", "c.lastMessagePreview", "c.unreadCount"])
      .where("sc.marketingLeadId", "=", id)
      .where("c.deletedAt", "is", null)
      .orderBy("c.lastMessageAt", "desc")
      .execute(),
    listNotes("lead", id),
    tagsFor("lead", [id]),
    activityFor("lead", id, 50),
    getDb()
      .selectFrom("marketingLeadAssignments as h")
      .leftJoin("users as f", "f.id", "h.fromUserId")
      .leftJoin("users as t", "t.id", "h.toUserId")
      .leftJoin("users as b", "b.id", "h.createdBy")
      .select(["h.id", "h.reason", "h.createdAt", "f.fullName as fromName", "t.fullName as toName", "b.fullName as byName"])
      .where("h.marketingLeadId", "=", id)
      .orderBy("h.createdAt", "desc")
      .execute(),
    findDuplicateLeads(lead, id),
  ]);
  return { ...lead, accounts, conversations, notes, tags, activity, assignments, duplicates };
}

/** Leads that look like the same person: same email, phone (last 9 digits), Instagram username or Facebook profile. */
export async function findDuplicateLeads(
  input: { phone?: string | null; email?: string | null; instagramUsername?: string | null; facebookProfile?: string | null },
  excludeId?: string,
) {
  const digits = phoneDigits(input.phone).slice(-9);
  const email = clean(input.email)?.toLowerCase();
  const ig = handle(input.instagramUsername)?.toLowerCase();
  const fb = clean(input.facebookProfile)?.toLowerCase();
  if (digits.length < 7 && !email && !ig && !fb) return [];
  return getDb()
    .selectFrom("marketingLeads")
    .select(["id", "reference", "fullName", "status"])
    .where("deletedAt", "is", null)
    .where((eb) =>
      eb.or([
        ...(email ? [eb(sql`lower(email)`, "=", email)] : []),
        ...(digits.length >= 7 ? [eb(sql`right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 9)`, "=", digits)] : []),
        ...(ig ? [eb(sql`lower(instagram_username)`, "=", ig)] : []),
        ...(fb ? [eb(sql`lower(facebook_profile)`, "=", fb)] : []),
      ]),
    )
    .$if(Boolean(excludeId), (qb) => qb.where("id", "!=", excludeId!))
    .orderBy("createdAt")
    .limit(5)
    .execute();
}

async function notifyAssignee(trx: Trx, actor: CurrentUser | null, leadId: string, toUserId: string) {
  if (toUserId === actor?.id) return;
  const lead = await trx
    .selectFrom("marketingLeads")
    .innerJoin("leadSources", "leadSources.code", "marketingLeads.source")
    .select(["marketingLeads.fullName", "marketingLeads.interestedProperty", "leadSources.crmSource"])
    .where("marketingLeads.id", "=", leadId)
    .executeTakeFirstOrThrow();
  await notify(trx, [
    {
      userId: toUserId,
      kind: "lead_assigned",
      params: { name: lead.fullName, source: lead.crmSource, enquiry: lead.interestedProperty ?? "" },
      link: `/marketing/leads/${leadId}`,
      dedupeKey: `marketing_lead:${leadId}:${toUserId}:${Date.now()}`,
    },
  ]);
}

/** Inserts a lead inside a transaction (used by manual entry, the inbox and lead-ad intake). */
export async function createMarketingLeadInTrx(
  trx: Trx,
  user: CurrentUser | null,
  input: MarketingLeadInput & { note?: string; isDemo?: boolean; externalLeadId?: string; externalFormId?: string; webhookEventId?: string },
): Promise<string> {
  if (!input.fullName?.trim()) throw new DomainError("invalid_input");
  if (input.assignedUserId && user) await assertAssignableOrSelf(trx, user, input.assignedUserId);
  const row = await trx
    .insertInto("marketingLeads")
    .values({
      ...leadValues(input),
      fullName: input.fullName.trim(),
      reference: sql<string>`'ML-' || lpad(nextval('marketing_lead_ref_seq')::text, 6, '0')`,
      source: input.source,
      priority: input.priority ?? "medium",
      assignedUserId: input.assignedUserId ?? null,
      externalLeadId: input.externalLeadId ?? null,
      externalFormId: input.externalFormId ?? null,
      webhookEventId: input.webhookEventId ?? null,
      isDemo: input.isDemo ?? false,
      createdBy: user?.id ?? null,
    })
    .returning(["id", "reference"])
    .executeTakeFirstOrThrow();
  await logActivity(trx, user, "lead", row.id, "created", { source: input.source });
  await audit(trx, user, "insert", "marketing_lead", row.id, { new: { reference: row.reference, source: input.source, assignedUserId: input.assignedUserId ?? null } });
  if (input.assignedUserId) {
    await trx
      .insertInto("marketingLeadAssignments")
      .values({ marketingLeadId: row.id, fromUserId: null, toUserId: input.assignedUserId, reason: "manual", createdBy: user?.id ?? null })
      .execute();
    await notifyAssignee(trx, user, row.id, input.assignedUserId);
  }
  if (input.note?.trim() && user) await insertNote(trx, user, "lead", row.id, input.note.trim().slice(0, 4000));
  return row.id;
}

/** Without assign permission you may only give a new lead to yourself. */
async function assertAssignableOrSelf(trx: Trx, user: CurrentUser, assigneeId: string) {
  if (assigneeId === user.id) return;
  if (!can(user, "assignSocial")) throw new DomainError("forbidden");
  await assertAssignable(trx, user, assigneeId);
}

export async function createMarketingLead(user: CurrentUser, input: MarketingLeadInput & { note?: string; confirmDuplicate?: boolean }): Promise<string> {
  if (!can(user, "viewMarketing")) throw new DomainError("forbidden");
  if (!input.confirmDuplicate) {
    const dupes = await findDuplicateLeads(input);
    if (dupes.length > 0) throw new DomainError("possible_duplicate_lead", dupes.map((d) => `${d.reference} ${d.fullName}`).join(", "));
  }
  // Someone who can only see their own leads keeps the ones they create.
  const assignedUserId = input.assignedUserId ?? (can(user, "assignSocial") ? undefined : ASSIGNABLE_ROLES.includes(user.role as never) ? user.id : undefined);
  return withActor(user, (trx) => createMarketingLeadInTrx(trx, user, { ...input, assignedUserId }));
}

async function loadLead(trx: Trx, id: string) {
  const lead = await trx.selectFrom("marketingLeads").selectAll().where("id", "=", id).where("deletedAt", "is", null).forUpdate().executeTakeFirst();
  if (!lead) throw new DomainError("not_found");
  return lead;
}

export async function updateMarketingLead(user: CurrentUser, id: string, input: Omit<MarketingLeadInput, "source" | "assignedUserId">) {
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    if (lead.status === "converted") throw new DomainError("marketing_not_editable");
    const values = leadValues(input);
    await trx
      .updateTable("marketingLeads")
      .set({ ...values, fullName: values.fullName ?? lead.fullName, priority: input.priority ?? lead.priority, updatedBy: user.id })
      .where("id", "=", id)
      .execute();
    const changed = Object.keys(values).filter((k) => String(values[k as keyof typeof values] ?? "") !== String(lead[k as keyof typeof lead] ?? ""));
    await logActivity(trx, user, "lead", id, "updated", { fields: changed });
    await audit(trx, user, "update", "marketing_lead", id, { new: values });
  });
}

export async function assignMarketingLead(user: CurrentUser, id: string, assigneeId: string | null) {
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    if (lead.assignedUserId === assigneeId) return;
    let targetName: string | null = null;
    if (can(user, "assignSocial")) {
      if (assigneeId) targetName = (await assertAssignable(trx, user, assigneeId)).fullName;
    } else {
      const taking = lead.assignedUserId === null && assigneeId === user.id;
      const handingOn = lead.assignedUserId === user.id;
      if (!taking && !handingOn) throw new DomainError("forbidden");
      if (assigneeId) {
        const target = await trx
          .selectFrom("users")
          .select(["fullName"])
          .where("id", "=", assigneeId)
          .where("isActive", "=", true)
          .where("role", "in", [...ASSIGNABLE_ROLES])
          .executeTakeFirst();
        if (!target) throw new DomainError("invalid_reference");
        targetName = target.fullName;
      }
    }
    await trx.updateTable("marketingLeads").set({ assignedUserId: assigneeId, updatedBy: user.id }).where("id", "=", id).execute();
    const reason = lead.assignedUserId === null ? "assigned" : assigneeId === null ? "released" : lead.assignedUserId === user.id ? "transferred" : "reassigned";
    await trx
      .insertInto("marketingLeadAssignments")
      .values({ marketingLeadId: id, fromUserId: lead.assignedUserId, toUserId: assigneeId, reason, createdBy: user.id })
      .execute();
    await logActivity(trx, user, "lead", id, reason, { to: targetName });
    if (assigneeId) await notifyAssignee(trx, user, id, assigneeId);
  });
}

export async function changeMarketingLeadStatus(user: CurrentUser, id: string, status: MarketingLeadStatus, lostReason?: string) {
  if (status === "converted") throw new DomainError("marketing_invalid_transition");
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    if (lead.status === "converted") throw new DomainError("marketing_not_editable");
    if (lead.status === status) return;
    if (status === "lost" && !lostReason?.trim()) throw new DomainError("exit_reason_required");
    await trx
      .updateTable("marketingLeads")
      .set({
        status,
        lostReason: status === "lost" ? lostReason!.trim() : null,
        nextFollowUpAt: status === "lost" ? null : lead.nextFollowUpAt,
        updatedBy: user.id,
      })
      .where("id", "=", id)
      .execute();
    await logActivity(trx, user, "lead", id, "status_changed", { from: lead.status, to: status, reason: lostReason ?? null });
  });
}

export async function setFollowUp(user: CurrentUser, id: string, at: string | null, note?: string) {
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    if (lead.status === "converted" || lead.status === "lost") throw new DomainError("marketing_not_editable");
    await trx
      .updateTable("marketingLeads")
      .set({ nextFollowUpAt: at ? new Date(at) : null, followUpNote: at ? (clean(note) ?? null) : null, updatedBy: user.id })
      .where("id", "=", id)
      .execute();
    await logActivity(trx, user, "lead", id, at ? "follow_up_set" : "follow_up_cleared", { at, note: clean(note) });
  });
}

/** Records that we contacted the lead today (moves a new lead to contacted). */
export async function logLeadContact(user: CurrentUser, id: string, note?: string) {
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    await trx
      .updateTable("marketingLeads")
      .set({ lastContactAt: sql`now()`, status: lead.status === "new" ? "contacted" : lead.status, updatedBy: user.id })
      .where("id", "=", id)
      .execute();
    await logActivity(trx, user, "lead", id, "contacted", { note: clean(note) });
  });
}

export async function addLeadNote(user: CurrentUser, id: string, body: string) {
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    await insertNote(trx, user, "lead", id, body);
  });
}

export async function removeLeadNote(user: CurrentUser, noteId: string) {
  await withActor(user, async (trx) => {
    const note = await trx.selectFrom("internalNotes").select("entityId").where("id", "=", noteId).executeTakeFirst();
    if (!note) throw new DomainError("not_found");
    const lead = await loadLead(trx, note.entityId);
    await assertReach(user, lead.assignedUserId);
    await removeNote(trx, user, noteId);
  });
}

export async function tagLead(user: CurrentUser, id: string, change: { add?: string; removeId?: string }) {
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    if (change.add) await addTag(trx, user, "lead", id, change.add);
    if (change.removeId) await removeTag(trx, user, "lead", id, change.removeId);
  });
}

/** Archives a lead (soft delete). Only people who see every lead may. */
export async function archiveMarketingLead(user: CurrentUser, id: string) {
  if (!can(user, "manageAllMarketingContent") && user.role !== "management") throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    if (lead.status === "converted") throw new DomainError("marketing_not_editable");
    await trx.updateTable("marketingLeads").set({ deletedAt: sql`now()`, updatedBy: user.id }).where("id", "=", id).execute();
    await trx.updateTable("socialContacts").set({ marketingLeadId: null }).where("marketingLeadId", "=", id).execute();
    await logActivity(trx, user, "lead", id, "archived");
    await audit(trx, user, "delete", "marketing_lead", id, { old: { reference: lead.reference } });
  });
}

/**
 * Hands a qualified lead to sales: creates (or reuses) the CRM contact and a CRM lead, routed to the lead's
 * assignee when they are a sales agent, otherwise round robin in `teamId`. The social lead becomes "converted".
 */
export async function convertMarketingLead(user: CurrentUser, id: string, input: { leadType: LeadType; teamId?: string }): Promise<string> {
  return withActor(user, async (trx) => {
    const lead = await loadLead(trx, id);
    await assertReach(user, lead.assignedUserId);
    if (lead.status === "converted") throw new DomainError("lead_already_converted");
    if (!CONVERTIBLE.includes(lead.status)) throw new DomainError("lead_not_qualified");
    if (!lead.phone && !lead.email) throw new DomainError("lead_needs_contact_detail");
    const source = await trx.selectFrom("leadSources").select("crmSource").where("code", "=", lead.source).executeTakeFirstOrThrow();
    const assignee = lead.assignedUserId
      ? await trx.selectFrom("users").select(["id", "role", "teamId", "isActive"]).where("id", "=", lead.assignedUserId).executeTakeFirst()
      : undefined;
    const salesOwner = assignee?.isActive && (assignee.role === "agent" || assignee.role === "sales_manager") ? assignee : undefined;
    const teamId = input.teamId ?? salesOwner?.teamId ?? null;
    if (!salesOwner && !teamId) throw new DomainError("invalid_input", "team");
    const listing = lead.listingId ? await trx.selectFrom("listings").select("reference").where("id", "=", lead.listingId).executeTakeFirst() : undefined;
    const summary = [lead.interestedProperty, lead.propertyLocation, lead.timeline ? `timeline: ${lead.timeline}` : null, `from ${lead.reference}`]
      .filter(Boolean)
      .join(" · ");
    const result = await intakeLead(
      trx,
      user,
      {
        name: lead.fullName,
        phone: lead.phone ?? undefined,
        email: lead.email ?? undefined,
        source: source.crmSource,
        type: input.leadType,
        reference: lead.reference,
        listingReference: salesOwner ? undefined : listing?.reference,
        budgetMax: lead.budgetMax ? Number(lead.budgetMax) : undefined,
        bedrooms: lead.bedrooms ?? undefined,
        message: summary,
      },
      { teamId, mode: salesOwner ? "pool" : "auto" },
    );
    if (result.status !== "created") throw new DomainError("lead_already_converted");
    if (salesOwner) await setLeadOwner(trx, user, result.leadId, null, salesOwner.id, "marketing_handover");
    await trx
      .updateTable("marketingLeads")
      .set({ status: "converted", convertedLeadId: result.leadId, convertedAt: sql`now()`, nextFollowUpAt: null, updatedBy: user.id })
      .where("id", "=", id)
      .execute();
    await logActivity(trx, user, "lead", id, "converted", { crmLeadId: result.leadId, contactReused: result.contactReused });
    return result.leadId;
  });
}

/**
 * Stores a Meta lead form submission. The Lead Ads webhook will call this; today only the "Simulate" tool does.
 * The same lead id twice is ignored.
 */
export async function receiveLeadAdSubmission(
  trx: Trx,
  event: {
    platform: "instagram" | "facebook";
    externalLeadId: string;
    externalFormId?: string;
    webhookEventId?: string;
    campaignId?: string | null;
    fullName: string;
    email?: string;
    phone?: string;
    interestedProperty?: string;
    isDemo?: boolean;
  },
): Promise<{ leadId: string; duplicate: boolean }> {
  const seen = await trx.selectFrom("marketingLeads").select("id").where("externalLeadId", "=", event.externalLeadId).executeTakeFirst();
  if (seen) return { leadId: seen.id, duplicate: true };
  const leadId = await createMarketingLeadInTrx(trx, null, {
    fullName: event.fullName,
    email: event.email,
    phone: event.phone,
    source: event.platform === "instagram" ? "instagram_lead_ads" : "facebook_lead_ads",
    campaignId: event.campaignId ?? undefined,
    interestedProperty: event.interestedProperty,
    externalLeadId: event.externalLeadId,
    externalFormId: event.externalFormId,
    webhookEventId: event.webhookEventId,
    isDemo: event.isDemo,
  });
  return { leadId, duplicate: false };
}

/** Demo tool: a lead form submission arrives from one of our campaigns. Nothing is fetched from Meta. */
export async function simulateLeadAd(
  user: CurrentUser,
  input: { platform: "instagram" | "facebook"; campaignId?: string; fullName: string; email?: string; interestedProperty?: string },
): Promise<string> {
  if (!can(user, "simulateSocialEvents")) throw new DomainError("forbidden");
  return withActor(user, async (trx) => {
    const { leadId } = await receiveLeadAdSubmission(trx, {
      platform: input.platform,
      externalLeadId: `demo_${crypto.randomUUID()}`,
      campaignId: input.campaignId ?? null,
      fullName: input.fullName,
      email: input.email,
      interestedProperty: input.interestedProperty,
      isDemo: true,
    });
    await logActivity(trx, user, "lead", leadId, "simulated_lead_ad");
    return leadId;
  });
}
