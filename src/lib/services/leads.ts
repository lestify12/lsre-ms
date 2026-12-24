import "server-only";
import { sql } from "kysely";
import type { FinanceType, LeadSource, LeadStatus, LeadType, PropertyType } from "../db-types";
import { audit, getDb, withActor, type Trx } from "../db";
import { can, decidesDirectly, recordScope, type AccessMode, type CurrentUser } from "../auth/permissions";
import { pickAgent, isStale, OPEN_LEAD_STATUSES } from "../domain/lead-routing";
import { DomainError } from "../errors";
import { notify } from "../notifications";
import { todayInDubai } from "../format";
import { requestApproval, type ApprovalContext } from "./approvals";
import { canAccessContact, createContact, reassignContactNow, type ContactInput } from "./contacts";
import { feeRuleOr } from "./fee-rules";

const PAGE_SIZE = 50;

/**
 * Leads a user may open (`read`) or change (`write`): agents open their team's leads and change their own
 * plus their team's pool (so they can take leads from it); sales managers their team's; others all.
 */
export function visibleLeads(user: CurrentUser, mode: AccessMode = "read") {
  const scope = recordScope(user, mode);
  return getDb()
    .selectFrom("leads")
    .$if(scope === "own", (qb) =>
      qb.where((eb) =>
        eb.or([
          eb("leads.ownerUserId", "=", user.id),
          ...(user.teamId ? [eb.and([eb("leads.status", "=", "in_pool"), eb("leads.teamId", "=", user.teamId)])] : []),
        ]),
      ),
    )
    .$if(scope === "team", (qb) =>
      qb.where((eb) =>
        eb.or([eb("leads.ownerUserId", "=", user.id), ...(user.teamId ? [eb("leads.teamId", "=", user.teamId)] : [])]),
      ),
    );
}

export async function canAccessLead(user: CurrentUser, leadId: string, mode: AccessMode = "read"): Promise<boolean> {
  return !!(await visibleLeads(user, mode).select("leads.id").where("leads.id", "=", leadId).executeTakeFirst());
}

const leadColumns = [
  "leads.id",
  "leads.leadType",
  "leads.source",
  "leads.sourceReference",
  "leads.status",
  "leads.ownerUserId",
  "leads.teamId",
  "leads.assignedAt",
  "leads.lastActivityAt",
  "leads.budgetMin",
  "leads.budgetMax",
  "leads.bedroomsMin",
  "leads.bedroomsMax",
  "leads.wantsReady",
  "leads.wantsOffplan",
  "leads.finance",
  "leads.purpose",
  "leads.lostReason",
  "leads.createdAt",
  "leads.contactId",
  "leads.enquiry",
] as const;

export type LeadView = "mine" | "pool" | "all";

export async function listLeads(
  user: CurrentUser,
  filters: { view: LeadView; status?: LeadStatus; q?: string; page?: number; openOnly?: boolean },
) {
  const page = Math.max(1, filters.page ?? 1);
  let q = visibleLeads(user)
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .leftJoin("users as owner", "owner.id", "leads.ownerUserId")
    .leftJoin("teams", "teams.id", "leads.teamId")
    .select([
      ...leadColumns,
      "contacts.fullName",
      "contacts.fullNameAr",
      "contacts.primaryPhone",
      "owner.fullName as ownerName",
      "teams.name as teamName",
      // First wanted community, and the next open task: for the one-line summary in the list.
      sql<string | null>`(select c.name from communities c where c.id = leads.community_ids[1])`.as("areaName"),
      sql<string | null>`(select c.name_ar from communities c where c.id = leads.community_ids[1])`.as("areaNameAr"),
      sql<string | null>`(select coalesce(a.subject, a.type::text) from activities a where a.lead_id = leads.id and a.completed_at is null and a.due_at is not null order by a.due_at limit 1)`.as(
        "nextTask",
      ),
      sql<Date | null>`(select a.due_at from activities a where a.lead_id = leads.id and a.completed_at is null and a.due_at is not null order by a.due_at limit 1)`.as(
        "nextTaskAt",
      ),
    ]);
  if (filters.view === "mine") q = q.where("leads.ownerUserId", "=", user.id);
  if (filters.view === "pool") q = q.where("leads.status", "=", "in_pool");
  if (filters.status) q = q.where("leads.status", "=", filters.status);
  else if (filters.openOnly) q = q.where("leads.status", "not in", ["converted", "lost"]);
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("contacts.fullName", "ilike", term), eb("contacts.primaryPhone", "ilike", term), eb("contacts.email", "ilike", term)]));
  }
  const rows = await q
    .orderBy(sql`coalesce(leads.last_activity_at, leads.assigned_at, leads.created_at)`, "desc")
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE)
    .execute();
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE, page };
}

/** Gives the lead's client a proper name, e.g. a lead made from a call as "Caller +971…". Anyone who can work the lead may do it. */
export async function renameLeadContact(user: CurrentUser, leadId: string, input: { fullName: string; fullNameAr?: string }) {
  if (!(await canAccessLead(user, leadId, "write"))) throw new DomainError("forbidden");
  const lead = await getDb()
    .selectFrom("leads")
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .select(["contacts.id", "contacts.fullName", "contacts.fullNameAr"])
    .where("leads.id", "=", leadId)
    .executeTakeFirst();
  if (!lead) throw new DomainError("not_found");
  const values = { fullName: input.fullName, fullNameAr: input.fullNameAr || null, updatedAt: new Date() };
  await withActor(user, async (trx) => {
    await trx.updateTable("contacts").set(values).where("id", "=", lead.id).execute();
    await audit(trx, user, "update", "contact", lead.id, { old: { fullName: lead.fullName, fullNameAr: lead.fullNameAr }, new: values });
  });
}

export async function getLead(user: CurrentUser, id: string) {
  const lead = await visibleLeads(user)
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .leftJoin("users as owner", "owner.id", "leads.ownerUserId")
    .leftJoin("teams", "teams.id", "leads.teamId")
    .select([
      ...leadColumns,
      sql<PropertyType[]>`leads.property_types::text[]`.as("propertyTypes"),
      sql<string[]>`leads.community_ids::text[]`.as("communityIds"),
      "contacts.fullName",
      "contacts.fullNameAr",
      "contacts.primaryPhone",
      "contacts.whatsappPhone",
      "contacts.email",
      "owner.fullName as ownerName",
      "teams.name as teamName",
    ])
    .where("leads.id", "=", id)
    .executeTakeFirst();
  return lead ?? null;
}

export async function leadAssignmentHistory(leadId: string) {
  return getDb()
    .selectFrom("leadAssignments")
    .leftJoin("users as toUser", "toUser.id", "leadAssignments.toUserId")
    .leftJoin("users as byUser", "byUser.id", "leadAssignments.assignedBy")
    .select([
      "leadAssignments.id",
      "leadAssignments.reason",
      "leadAssignments.createdAt",
      "toUser.fullName as toName",
      "byUser.fullName as byName",
    ])
    .where("leadAssignments.leadId", "=", leadId)
    .orderBy("leadAssignments.createdAt", "desc")
    .execute();
}

export type LeadRequirements = {
  budgetMin?: number;
  budgetMax?: number;
  propertyTypes: PropertyType[];
  bedroomsMin?: number;
  bedroomsMax?: number;
  communityIds: string[];
  wantsReady?: boolean;
  wantsOffplan?: boolean;
  finance?: FinanceType;
  purpose?: string;
};

function requirementValues(r: LeadRequirements) {
  return {
    budgetMin: r.budgetMin === undefined ? null : String(r.budgetMin),
    budgetMax: r.budgetMax === undefined ? null : String(r.budgetMax),
    propertyTypes: r.propertyTypes,
    bedroomsMin: r.bedroomsMin ?? null,
    bedroomsMax: r.bedroomsMax ?? null,
    communityIds: r.communityIds,
    wantsReady: r.wantsReady ?? null,
    wantsOffplan: r.wantsOffplan ?? null,
    finance: r.finance ?? null,
    purpose: r.purpose ?? null,
  };
}

/** Picks the next agent in a team by round-robin. */
export async function nextAgentInTeam(trx: Trx, teamId: string): Promise<string | null> {
  const candidates = await trx
    .selectFrom("users")
    .select(["id", "lastLeadAssignedAt", "brn", "brnExpiry"])
    .where("teamId", "=", teamId)
    .where("role", "=", "agent")
    .where("isActive", "=", true)
    .execute();
  return pickAgent(candidates, todayInDubai());
}

/** Sets a lead's owner and records the change. `toUserId` null puts the lead in the team pool. */
export async function setLeadOwner(
  trx: Trx,
  actor: CurrentUser | null,
  leadId: string,
  fromUserId: string | null,
  toUserId: string | null,
  reason: string,
) {
  const now = new Date();
  await trx
    .updateTable("leads")
    .set(
      toUserId
        ? { ownerUserId: toUserId, assignedAt: now, lastActivityAt: null, awaitingDirector: false, status: sql`case when status = 'in_pool' then 'new'::lead_status else status end` }
        : { ownerUserId: null, awaitingDirector: false, status: "in_pool" },
    )
    .where("id", "=", leadId)
    .execute();
  const assignment = await trx
    .insertInto("leadAssignments")
    .values({ leadId, fromUserId, toUserId, reason, assignedBy: actor?.id ?? null })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (toUserId && toUserId !== actor?.id) {
    const info = await trx
      .selectFrom("leads")
      .innerJoin("contacts", "contacts.id", "leads.contactId")
      .select(["contacts.fullName", "leads.source", "leads.enquiry"])
      .where("leads.id", "=", leadId)
      .executeTakeFirstOrThrow();
    await notify(trx, [
      {
        userId: toUserId,
        kind: "lead_assigned",
        params: { name: info.fullName, source: info.source, enquiry: info.enquiry?.slice(0, 140) ?? "" },
        link: `/leads/${leadId}`,
        dedupeKey: `lead:${assignment.id}`,
      },
    ]);
  }
  if (toUserId) {
    await trx.updateTable("users").set({ lastLeadAssignedAt: now }).where("id", "=", toUserId).execute();
    // The new owner also takes over the client if nobody (or the previous lead owner) owned it.
    const lead = await trx.selectFrom("leads").select("contactId").where("id", "=", leadId).executeTakeFirstOrThrow();
    await trx
      .updateTable("contacts")
      .set({ ownerUserId: toUserId })
      .where("id", "=", lead.contactId)
      .where((eb) => eb.or([eb("ownerUserId", "is", null), ...(fromUserId ? [eb("ownerUserId", "=", fromUserId)] : [])]))
      .execute();
  }
}

export type CreateLeadInput = LeadRequirements & {
  contactId?: string;
  newContact?: ContactInput & { confirmDuplicate?: boolean };
  leadType: LeadType;
  source: LeadSource;
  sourceReference?: string;
  /** "me", "auto" (round-robin in team), "pool", or a user id. Agents always get "me". */
  assignTo?: string;
  teamId?: string;
};

export async function createLead(user: CurrentUser, input: CreateLeadInput): Promise<string> {
  if (!can(user, "manageLeads")) throw new DomainError("forbidden");
  if (input.contactId && !(await canAccessContact(user, input.contactId, "write"))) throw new DomainError("invalid_reference");
  const contactId = input.contactId ?? (input.newContact ? await createContact(user, input.newContact) : null);
  if (!contactId) throw new DomainError("invalid_input");

  return withActor(user, async (trx) => {
    const assignTo = can(user, "assignLeads") ? (input.assignTo ?? "me") : "me";
    let teamId = input.teamId ?? user.teamId;
    let ownerId: string | null = null;
    if (assignTo === "me") ownerId = user.id;
    else if (assignTo === "auto") ownerId = teamId ? await nextAgentInTeam(trx, teamId) : null;
    else if (assignTo !== "pool") {
      const target = await trx.selectFrom("users").select(["id", "teamId"]).where("id", "=", assignTo).where("isActive", "=", true).executeTakeFirst();
      if (!target) throw new DomainError("invalid_reference");
      if (recordScope(user, "write") === "team" && target.teamId !== user.teamId) throw new DomainError("forbidden");
      ownerId = target.id;
      teamId = target.teamId ?? teamId;
    }
    const lead = await trx
      .insertInto("leads")
      .values({
        contactId,
        leadType: input.leadType,
        source: input.source,
        sourceReference: input.sourceReference ?? null,
        status: ownerId ? "new" : "in_pool",
        teamId: teamId ?? null,
        ...requirementValues(input),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await setLeadOwner(trx, user, lead.id, null, ownerId, assignTo === "auto" ? "round_robin" : ownerId ? "manual" : "pool");
    await audit(trx, user, "insert", "lead", lead.id, { new: { contactId, leadType: input.leadType, ownerId } });
    return lead.id;
  });
}

export async function updateLeadRequirements(user: CurrentUser, leadId: string, r: LeadRequirements) {
  if (!(await canAccessLead(user, leadId, "write"))) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    await trx.updateTable("leads").set({ ...requirementValues(r), lastActivityAt: new Date() }).where("id", "=", leadId).execute();
    await audit(trx, user, "update", "lead", leadId, { new: r });
  });
}

export async function changeLeadStatus(user: CurrentUser, leadId: string, status: LeadStatus, lostReason?: string) {
  const lead = await getLead(user, leadId);
  if (!lead) throw new DomainError("not_found");
  if (!(await canAccessLead(user, leadId, "write"))) throw new DomainError("forbidden");
  if (status === "in_pool") throw new DomainError("invalid_input");
  if (lead.status === "in_pool") throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    await trx
      .updateTable("leads")
      .set({ status, lostReason: status === "lost" ? (lostReason ?? null) : null, lastActivityAt: new Date() })
      .where("id", "=", leadId)
      .execute();
    await audit(trx, user, "update", "lead", leadId, { old: { status: lead.status }, new: { status, lostReason } });
  });
}

/**
 * Admins delete a junk lead (spam, wrong number, not a sales enquiry). Refused once the lead has a deal. Its tasks and
 * assignment history go with it; linked chats and form records stay, unlinked. The client's contact is deleted too
 * when nothing else uses it (another lead, a deal, documents, a listing).
 */
export async function deleteLead(user: CurrentUser, leadId: string) {
  if (!can(user, "manageSettings")) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    const lead = await trx.selectFrom("leads").select(["id", "contactId", "status", "source"]).where("id", "=", leadId).executeTakeFirst();
    if (!lead) throw new DomainError("not_found");
    const deal = await trx.selectFrom("deals").select("id").where("leadId", "=", leadId).limit(1).executeTakeFirst();
    if (deal) throw new DomainError("lead_has_deal");
    await trx.deleteFrom("activities").where("leadId", "=", leadId).execute();
    await trx.deleteFrom("leadAssignments").where("leadId", "=", leadId).execute();
    await trx.updateTable("marketingLeads").set({ convertedLeadId: null }).where("convertedLeadId", "=", leadId).execute();
    await trx.deleteFrom("leads").where("id", "=", leadId).execute();
    await audit(trx, user, "delete", "lead", leadId, { old: { status: lead.status, source: lead.source, contactId: lead.contactId } });

    const docs = await trx.selectFrom("documents").select("id").where("ownerType", "=", "contact").where("ownerId", "=", lead.contactId).limit(1).executeTakeFirst();
    if (docs) return;
    // Any other use of the contact (another lead, a deal party, an owned property, a portal login…) is a foreign key:
    // try the delete inside a savepoint and keep the contact if the database refuses.
    await sql`savepoint drop_contact`.execute(trx);
    try {
      await trx.deleteFrom("contacts").where("id", "=", lead.contactId).execute();
      await sql`release savepoint drop_contact`.execute(trx);
      await audit(trx, user, "delete", "contact", lead.contactId, { old: { withLead: leadId } });
    } catch (err) {
      if ((err as { code?: string }).code !== "23503") throw err;
      await sql`rollback to savepoint drop_contact`.execute(trx);
    }
  });
}

/**
 * Managers assign a lead to an agent, to the next agent by round-robin ("auto"), or to the pool ("pool").
 * Moving a lead to an agent of another team needs management approval unless management does it.
 */
export async function assignLead(user: CurrentUser, leadId: string, assignTo: string): Promise<"applied" | "pending_approval"> {
  if (!can(user, "assignLeads")) throw new DomainError("forbidden");
  const lead = await getLead(user, leadId);
  if (!lead) throw new DomainError("not_found");
  if (!(await canAccessLead(user, leadId, "write"))) throw new DomainError("forbidden");
  return withActor(user, async (trx) => {
    let toUserId: string | null = null;
    if (assignTo === "auto") {
      if (!lead.teamId) throw new DomainError("invalid_input");
      toUserId = await nextAgentInTeam(trx, lead.teamId);
    } else if (assignTo !== "pool") {
      const target = await trx.selectFrom("users").select(["id", "teamId", "fullName"]).where("id", "=", assignTo).where("isActive", "=", true).executeTakeFirst();
      if (!target) throw new DomainError("invalid_reference");
      if (target.teamId !== lead.teamId && !decidesDirectly(user)) {
        await requestApproval(trx, user, {
          kind: "cross_team_reassign",
          entityType: "lead",
          entityId: leadId,
          payload: { summary: `${lead.fullName} → ${target.fullName}`, link: `/leads/${leadId}`, teamId: lead.teamId, entity: "lead", toUserId: target.id },
        });
        return "pending_approval";
      }
      toUserId = target.id;
    }
    await moveLead(trx, user, leadId, lead.ownerUserId, lead.teamId, toUserId, assignTo === "auto" ? "round_robin" : toUserId ? "manual" : "pool");
    return "applied";
  });
}

async function moveLead(
  trx: Trx,
  user: CurrentUser,
  leadId: string,
  fromUserId: string | null,
  fromTeamId: string | null,
  toUserId: string | null,
  reason: string,
) {
  if (toUserId) {
    const target = await trx.selectFrom("users").select("teamId").where("id", "=", toUserId).executeTakeFirstOrThrow();
    if (target.teamId && target.teamId !== fromTeamId) {
      await trx.updateTable("leads").set({ teamId: target.teamId }).where("id", "=", leadId).execute();
    }
  }
  await setLeadOwner(trx, user, leadId, fromUserId, toUserId, reason);
  await audit(trx, user, "update", "lead", leadId, { old: { ownerUserId: fromUserId }, new: { ownerUserId: toUserId } });
}

/** Approved move of a lead or client to an agent of another team. */
export async function applyCrossTeamReassign(ctx: ApprovalContext) {
  const toUserId = ctx.payload.toUserId as string;
  const target = await ctx.trx.selectFrom("users").select(["id", "isActive"]).where("id", "=", toUserId).executeTakeFirst();
  if (!target?.isActive) throw new DomainError("invalid_reference");
  if (ctx.payload.entity === "contact") {
    await reassignContactNow(ctx.trx, ctx.decider, ctx.entityId, toUserId);
    return;
  }
  const lead = await ctx.trx.selectFrom("leads").select(["id", "ownerUserId", "teamId"]).where("id", "=", ctx.entityId).executeTakeFirst();
  if (!lead) throw new DomainError("not_found");
  await moveLead(ctx.trx, ctx.decider, lead.id, lead.ownerUserId, lead.teamId, toUserId, "manual");
}

/** An agent takes a lead from their team's pool. */
export async function takeLeadFromPool(user: CurrentUser, leadId: string) {
  await withActor(user, async (trx) => {
    const lead = await trx
      .selectFrom("leads")
      .select(["id", "status", "teamId"])
      .where("id", "=", leadId)
      .forUpdate()
      .executeTakeFirst();
    if (!lead || lead.status !== "in_pool") throw new DomainError("not_found");
    if (recordScope(user) !== "all" && lead.teamId !== user.teamId) throw new DomainError("forbidden");
    await setLeadOwner(trx, user, leadId, null, user.id, "taken_from_pool");
  });
}

/**
 * Daily job: open leads whose owner logged no activity within the configured days go back to the team pool.
 * Returns the number of leads moved.
 */
export async function reclaimStaleLeads(now = new Date()): Promise<number> {
  const db = getDb();
  const daysNew = await feeRuleOr("lead_reclaim_days_new", 3);
  const daysActive = await feeRuleOr("lead_reclaim_days_active", 14);
  const candidates = await db
    .selectFrom("leads")
    .select(["id", "status", "ownerUserId", "lastActivityAt", "assignedAt", "createdAt"])
    .where("ownerUserId", "is not", null)
    .where("awaitingDirector", "=", false)
    .where("status", "in", OPEN_LEAD_STATUSES)
    .execute();
  const stale = candidates.filter((l) => isStale(l, now, daysNew, daysActive));
  for (const lead of stale) {
    await db.transaction().execute((trx) => setLeadOwner(trx, null, lead.id, lead.ownerUserId, null, "pool_reclaim"));
  }
  return stale.length;
}

/** When a user is deactivated, their open leads go back to the pool. */
export async function releaseLeadsOf(trx: Trx, actor: CurrentUser, userId: string) {
  const leads = await trx
    .selectFrom("leads")
    .select(["id"])
    .where("ownerUserId", "=", userId)
    .where("status", "in", OPEN_LEAD_STATUSES)
    .execute();
  for (const lead of leads) await setLeadOwner(trx, actor, lead.id, userId, null, "owner_deactivated");
  return leads.length;
}
