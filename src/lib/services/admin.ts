import "server-only";
import type { AuditAction, UserRole } from "../db-types";
import { audit, getDb, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { releaseLeadsOf } from "./leads";

function requireAdmin(user: CurrentUser) {
  if (!can(user, "manageUsers")) throw new DomainError("forbidden");
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export type UserInput = {
  email: string;
  fullName: string;
  fullNameAr?: string;
  phone?: string;
  role: UserRole;
  teamId?: string;
  commissionTierId?: string;
  brn?: string;
  brnExpiry?: string;
  languages?: string;
};

function userValues(u: UserInput) {
  return {
    email: u.email.toLowerCase(),
    fullName: u.fullName,
    fullNameAr: u.fullNameAr ?? null,
    phone: u.phone ?? null,
    role: u.role,
    teamId: u.teamId ?? null,
    commissionTierId: u.commissionTierId ?? null,
    brn: u.brn ?? null,
    brnExpiry: u.brnExpiry ?? null,
    languages: (u.languages ?? "")
      .split(",")
      .map((l) => l.trim())
      .filter(Boolean),
  };
}

export async function listUsers(filters: { q?: string; showInactive?: boolean } = {}) {
  return getDb()
    .selectFrom("users")
    .leftJoin("teams", "teams.id", "users.teamId")
    .leftJoin("commissionTiers", "commissionTiers.id", "users.commissionTierId")
    .select([
      "users.id",
      "users.email",
      "users.fullName",
      "users.role",
      "users.brn",
      "users.brnExpiry",
      "users.isActive",
      "teams.name as teamName",
      "commissionTiers.name as tierName",
    ])
    .$if(!filters.showInactive, (qb) => qb.where("users.isActive", "=", true))
    .$if(!!filters.q, (qb) => qb.where((eb) => eb.or([eb("users.fullName", "ilike", `%${filters.q}%`), eb("users.email", "ilike", `%${filters.q}%`)])))
    .orderBy("users.fullName")
    .execute();
}

export async function getUser(id: string) {
  return getDb().selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst();
}

/** What a user is working on now: their open leads and the deals they are an agent on that are still in progress. */
export async function userWorkload(id: string): Promise<{ openLeads: number; activeDeals: number }> {
  const db = getDb();
  const [leads, deals] = await Promise.all([
    db
      .selectFrom("leads")
      .select(db.fn.countAll<string>().as("n"))
      .where("ownerUserId", "=", id)
      .where("status", "not in", ["converted", "lost", "in_pool"])
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("dealAgents")
      .innerJoin("deals", "deals.id", "dealAgents.dealId")
      .select(db.fn.countAll<string>().as("n"))
      .where("dealAgents.userId", "=", id)
      .where("deals.stage", "not in", ["closed", "cancelled", "fallen_through"])
      .executeTakeFirstOrThrow(),
  ]);
  return { openLeads: Number(leads.n), activeDeals: Number(deals.n) };
}

export async function createUser(actor: CurrentUser, input: UserInput): Promise<string> {
  requireAdmin(actor);
  return withActor(actor, async (trx) => {
    const row = await trx.insertInto("users").values(userValues(input)).returning("id").executeTakeFirstOrThrow();
    await audit(trx, actor, "insert", "user", row.id, { new: input });
    return row.id;
  });
}

export async function updateUser(actor: CurrentUser, id: string, input: UserInput) {
  requireAdmin(actor);
  await withActor(actor, async (trx) => {
    const old = await trx.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst();
    if (!old) throw new DomainError("not_found");
    if (old.id === actor.id && input.role !== old.role) throw new DomainError("forbidden", "own role");
    await trx.updateTable("users").set(userValues(input)).where("id", "=", id).execute();
    await audit(trx, actor, "update", "user", id, { old, new: input });
  });
}

/** Deactivation removes access at the next request and returns the user's open leads to the pool. */
export async function setUserActive(actor: CurrentUser, id: string, isActive: boolean): Promise<number> {
  requireAdmin(actor);
  if (id === actor.id) throw new DomainError("forbidden");
  return withActor(actor, async (trx) => {
    await trx
      .updateTable("users")
      .set({ isActive, deactivatedAt: isActive ? null : new Date() })
      .where("id", "=", id)
      .execute();
    const released = isActive ? 0 : await releaseLeadsOf(trx, actor, id);
    await audit(trx, actor, "update", "user", id, { new: { isActive, leadsReleased: released } });
    return released;
  });
}

// ---------------------------------------------------------------------------
// Teams and tiers
// ---------------------------------------------------------------------------

export async function listTeamsWithMembers() {
  return getDb()
    .selectFrom("teams")
    .leftJoin("users as manager", "manager.id", "teams.managerId")
    .select(["teams.id", "teams.name", "teams.managerId", "manager.fullName as managerName"])
    .select((eb) =>
      eb
        .selectFrom("users")
        .select(eb.fn.countAll<string>().as("n"))
        .whereRef("users.teamId", "=", "teams.id")
        .where("users.isActive", "=", true)
        .as("memberCount"),
    )
    .orderBy("teams.name")
    .execute();
}

export async function saveTeam(actor: CurrentUser, input: { id?: string; name: string; managerId?: string }) {
  requireAdmin(actor);
  await withActor(actor, async (trx) => {
    const values = { name: input.name, managerId: input.managerId ?? null };
    if (input.id) {
      await trx.updateTable("teams").set(values).where("id", "=", input.id).execute();
      await audit(trx, actor, "update", "team", input.id, { new: values });
    } else {
      const row = await trx.insertInto("teams").values(values).returning("id").executeTakeFirstOrThrow();
      await audit(trx, actor, "insert", "team", row.id, { new: values });
    }
  });
}

export async function listTiers() {
  return getDb().selectFrom("commissionTiers").selectAll().orderBy("agentSharePct").execute();
}

export async function saveTier(actor: CurrentUser, input: { id?: string; name: string; agentSharePct: number }) {
  requireAdmin(actor);
  await withActor(actor, async (trx) => {
    const values = { name: input.name, agentSharePct: String(input.agentSharePct) };
    if (input.id) {
      await trx.updateTable("commissionTiers").set(values).where("id", "=", input.id).execute();
      await audit(trx, actor, "update", "commission_tier", input.id, { new: values });
    } else {
      const row = await trx.insertInto("commissionTiers").values(values).returning("id").executeTakeFirstOrThrow();
      await audit(trx, actor, "insert", "commission_tier", row.id, { new: values });
    }
  });
}

// ---------------------------------------------------------------------------
// Fee rules and company
// ---------------------------------------------------------------------------

/** Settings of features that were removed: kept in the database, no longer shown. */
const RETIRED_FEE_RULES = ["aml_cash_reporting_threshold_aed"];

export async function listFeeRules() {
  return getDb()
    .selectFrom("feeRules")
    .selectAll()
    .where("key", "not in", RETIRED_FEE_RULES)
    .orderBy("key")
    .orderBy("effectiveFrom", "desc")
    .execute();
}

/**
 * Sets a new value for a setting from `effectiveFrom`. The value in force before that date
 * is closed off on the same day, so history stays intact.
 */
export async function setFeeRule(actor: CurrentUser, input: { key: string; value: number; effectiveFrom: string }) {
  if (!can(actor, "manageSettings")) throw new DomainError("forbidden");
  await withActor(actor, async (trx) => {
    const later = await trx.selectFrom("feeRules").select("id").where("key", "=", input.key).where("effectiveFrom", ">=", input.effectiveFrom).executeTakeFirst();
    if (later) throw new DomainError("duplicate");
    const current = await trx
      .selectFrom("feeRules")
      .selectAll()
      .where("key", "=", input.key)
      .where("effectiveFrom", "<", input.effectiveFrom)
      .where((eb) => eb.or([eb("effectiveTo", "is", null), eb("effectiveTo", ">", input.effectiveFrom)]))
      .orderBy("effectiveFrom", "desc")
      .executeTakeFirst();
    if (!current) throw new DomainError("invalid_input", input.key);
    await trx.updateTable("feeRules").set({ effectiveTo: input.effectiveFrom }).where("id", "=", current.id).execute();
    const row = await trx
      .insertInto("feeRules")
      .values({ key: input.key, valueNumeric: String(input.value), description: current.description, effectiveFrom: input.effectiveFrom })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, actor, "insert", "fee_rule", row.id, { old: { value: current.valueNumeric }, new: input });
  });
}

export async function getCompany() {
  return getDb().selectFrom("company").selectAll().executeTakeFirst();
}

export async function saveCompany(
  actor: CurrentUser,
  input: { legalName: string; legalNameAr?: string; orn: string; tradeLicenceNo: string; trn?: string; address?: string },
) {
  if (!can(actor, "manageSettings")) throw new DomainError("forbidden");
  await withActor(actor, async (trx) => {
    const values = {
      legalName: input.legalName,
      legalNameAr: input.legalNameAr ?? null,
      orn: input.orn,
      tradeLicenceNo: input.tradeLicenceNo,
      trn: input.trn ?? null,
      address: input.address ?? null,
    };
    await trx
      .insertInto("company")
      .values({ id: 1, ...values })
      .onConflict((oc) => oc.column("id").doUpdateSet(values))
      .execute();
    await audit(trx, actor, "update", "company", null, { new: values });
  });
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

const AUDIT_PAGE = 100;

export async function listAuditLog(filters: { entityType?: string; entityId?: string; userId?: string; action?: AuditAction; page?: number }) {
  const page = Math.max(1, filters.page ?? 1);
  const rows = await getDb()
    .selectFrom("auditLog")
    .leftJoin("users", "users.id", "auditLog.userId")
    .select([
      "auditLog.id",
      "auditLog.action",
      "auditLog.entityType",
      "auditLog.entityId",
      "auditLog.oldValues",
      "auditLog.newValues",
      "auditLog.createdAt",
      "users.fullName as userName",
    ])
    .$if(!!filters.entityType, (qb) => qb.where("auditLog.entityType", "=", filters.entityType!))
    .$if(!!filters.entityId, (qb) => qb.where("auditLog.entityId", "=", filters.entityId!))
    .$if(!!filters.userId, (qb) => qb.where("auditLog.userId", "=", filters.userId!))
    .$if(!!filters.action, (qb) => qb.where("auditLog.action", "=", filters.action!))
    .orderBy("auditLog.id", "desc")
    .limit(AUDIT_PAGE + 1)
    .offset((page - 1) * AUDIT_PAGE)
    .execute();
  return { rows: rows.slice(0, AUDIT_PAGE), hasMore: rows.length > AUDIT_PAGE, page };
}

export async function auditEntityTypes() {
  const rows = await getDb().selectFrom("auditLog").select("entityType").distinct().orderBy("entityType").execute();
  return rows.map((r) => r.entityType);
}

