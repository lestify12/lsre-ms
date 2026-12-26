import "server-only";
import { sql } from "kysely";
import type { InventoryStatus, MilestoneTrigger, ProjectStatus, PropertyType } from "../db-types";
import { audit, getDb, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { assertPlanTotals100 } from "../domain/payment-schedule";
import { DomainError } from "../errors";
import { todayInDubai } from "../format";
import { deleteObject, putObject } from "../storage";

function requireManage(user: CurrentUser) {
  if (!can(user, "manageProjects")) throw new DomainError("forbidden");
}

// ---------------------------------------------------------------------------
// Developers
// ---------------------------------------------------------------------------

export type DeveloperInput = {
  name: string;
  nameAr?: string;
  trn?: string;
  defaultCommissionPct?: number;
  defaultEligibilityPct?: number;
  paymentTermsDays?: number;
  notes?: string;
};

function developerValues(d: DeveloperInput) {
  return {
    name: d.name,
    nameAr: d.nameAr ?? null,
    trn: d.trn ?? null,
    defaultCommissionPct: d.defaultCommissionPct === undefined ? null : String(d.defaultCommissionPct),
    defaultEligibilityPct: d.defaultEligibilityPct === undefined ? null : String(d.defaultEligibilityPct),
    paymentTermsDays: d.paymentTermsDays ?? null,
    notes: d.notes ?? null,
  };
}

/** Our agency's registration with a developer, edited in its own box on the developer page. */
export type DeveloperRegistrationInput = {
  isRegistered: boolean;
  agencyRegistrationId?: string;
  agencyAgreementExpiry?: string;
  registeredOn?: string;
  registeredEmail?: string;
  registeredContactName?: string;
  registeredPhone?: string;
  developerContactName?: string;
  developerContactEmail?: string;
  developerContactPhone?: string;
  registrationNotes?: string;
};

export async function updateDeveloperRegistration(user: CurrentUser, id: string, r: DeveloperRegistrationInput) {
  requireManage(user);
  const values = {
    isRegistered: r.isRegistered,
    agencyRegistrationId: r.agencyRegistrationId ?? null,
    agencyAgreementExpiry: r.agencyAgreementExpiry ?? null,
    registeredOn: r.registeredOn ?? null,
    registeredEmail: r.registeredEmail ?? null,
    registeredContactName: r.registeredContactName ?? null,
    registeredPhone: r.registeredPhone ?? null,
    developerContactName: r.developerContactName ?? null,
    developerContactEmail: r.developerContactEmail ?? null,
    developerContactPhone: r.developerContactPhone ?? null,
    registrationNotes: r.registrationNotes ?? null,
  };
  await withActor(user, async (trx) => {
    const old = await trx.selectFrom("developers").selectAll().where("id", "=", id).executeTakeFirst();
    if (!old) throw new DomainError("not_found");
    await trx.updateTable("developers").set(values).where("id", "=", id).execute();
    await audit(trx, user, "update", "developer", id, { new: { registration: values } });
  });
}

/**
 * Developers, with how many projects each has. `registered`: "yes" for those we are registered with (marked
 * registered, or a registration ID is entered), "no" for the rest.
 */
export async function listDevelopers(filters: { q?: string; registered?: "yes" | "no" } = {}) {
  let q = getDb()
    .selectFrom("developers")
    .selectAll("developers")
    .select((eb) =>
      eb.selectFrom("projects").select(eb.fn.countAll<string>().as("n")).whereRef("projects.developerId", "=", "developers.id").as("projectCount"),
    );
  if (filters.q) {
    const like = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("name", "ilike", like), eb("nameAr", "ilike", like), eb("agencyRegistrationId", "ilike", like)]));
  }
  const registered = sql<boolean>`(is_registered or nullif(trim(agency_registration_id), '') is not null)`;
  if (filters.registered === "yes") q = q.where(registered);
  if (filters.registered === "no") q = q.where(sql<boolean>`not ${registered}`);
  return q.orderBy("name").execute();
}

/** Our standing with a developer: registered (with no expiry or one still ahead), registration expired, or not registered. */
export function registrationStatus(d: { isRegistered: boolean; agencyRegistrationId: string | null; agencyAgreementExpiry: string | null }, today: string) {
  if (!d.isRegistered && !d.agencyRegistrationId?.trim()) return "none" as const;
  if (d.agencyAgreementExpiry && d.agencyAgreementExpiry < today) return "expired" as const;
  return "registered" as const;
}

export async function getDeveloper(id: string) {
  return getDb().selectFrom("developers").selectAll().where("id", "=", id).executeTakeFirst();
}

export async function createDeveloper(user: CurrentUser, input: DeveloperInput): Promise<string> {
  requireManage(user);
  return withActor(user, async (trx) => {
    const row = await trx.insertInto("developers").values(developerValues(input)).returning("id").executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "developer", row.id, { new: input });
    return row.id;
  });
}

export async function updateDeveloper(user: CurrentUser, id: string, input: DeveloperInput) {
  requireManage(user);
  await withActor(user, async (trx) => {
    const old = await trx.selectFrom("developers").selectAll().where("id", "=", id).executeTakeFirst();
    if (!old) throw new DomainError("not_found");
    await trx.updateTable("developers").set(developerValues(input)).where("id", "=", id).execute();
    await audit(trx, user, "update", "developer", id, { old, new: input });
  });
}

/**
 * Deletes a developer with its projects, their units, payment plans and commission rules. Admins only.
 * Refused while anything that must be kept depends on it: deals on its units or plans, commissions it pays, or
 * documents filed under it or its projects. Marketing campaigns, marketing leads and buildings that only point at it
 * lose the link and stay.
 */
/**
 * Deletes one project with its units, payment plans and commission rules (admins only). Refused while deals
 * use its units or plans, or documents are filed under it. Campaigns and marketing leads keep their record and
 * lose the link.
 */
export async function deleteProject(user: CurrentUser, id: string) {
  if (!can(user, "manageSettings")) throw new DomainError("forbidden");
  const coverKey = await withActor(user, async (trx) => {
    const project = await trx.selectFrom("projects").selectAll().where("id", "=", id).executeTakeFirst();
    if (!project) throw new DomainError("not_found");
    const count = async (q: Promise<{ n: string | number | bigint } | undefined>) => Number((await q)?.n ?? 0);
    const deals = await count(
      trx
        .selectFrom("deals")
        .select((eb) => eb.fn.countAll().as("n"))
        .where((eb) =>
          eb.or([
            eb("projectUnitId", "in", eb.selectFrom("projectUnits").select("id").where("projectId", "=", id)),
            eb("paymentPlanId", "in", eb.selectFrom("paymentPlans").select("id").where("projectId", "=", id)),
          ]),
        )
        .executeTakeFirst() as Promise<{ n: string } | undefined>,
    );
    const documents = await count(
      trx.selectFrom("documents").select((eb) => eb.fn.countAll().as("n")).where("ownerType", "=", "project").where("ownerId", "=", id).executeTakeFirst() as Promise<{ n: string } | undefined>,
    );
    const blockers = [deals && `${deals} deals`, documents && `${documents} documents`].filter(Boolean);
    if (blockers.length) throw new DomainError("project_in_use", blockers.join(", "));
    const units = await count(trx.selectFrom("projectUnits").select((eb) => eb.fn.countAll().as("n")).where("projectId", "=", id).executeTakeFirst() as Promise<{ n: string } | undefined>);

    await trx.updateTable("marketingCampaigns").set({ projectId: null }).where("projectId", "=", id).execute();
    await trx.updateTable("marketingLeads").set({ projectId: null }).where("projectId", "=", id).execute();
    await trx.deleteFrom("paymentPlans").where("projectId", "=", id).execute();
    await trx.deleteFrom("projectUnits").where("projectId", "=", id).execute();
    await trx.deleteFrom("projectCommissionRules").where("projectId", "=", id).execute();
    await trx.deleteFrom("projects").where("id", "=", id).execute();
    const { coverKey: key, ...rest } = project;
    await audit(trx, user, "delete", "project", id, { old: { ...rest, units } });
    return key;
  });
  // The record is gone; a cover file left behind by a failed delete is unreachable.
  if (coverKey) await deleteObject(coverKey).catch(() => undefined);
}

export async function deleteDeveloper(user: CurrentUser, id: string) {
  if (!can(user, "manageSettings")) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    const dev = await trx.selectFrom("developers").selectAll().where("id", "=", id).executeTakeFirst();
    if (!dev) throw new DomainError("not_found");
    const projectIds = (await trx.selectFrom("projects").select("id").where("developerId", "=", id).execute()).map((p) => p.id);
    const count = async (q: Promise<{ n: string | number | bigint } | undefined>) => Number((await q)?.n ?? 0);
    const has = projectIds.length > 0;
    const deals = has
      ? await count(
          trx
            .selectFrom("deals")
            .select((eb) => eb.fn.countAll().as("n"))
            .where((eb) =>
              eb.or([
                eb("projectUnitId", "in", eb.selectFrom("projectUnits").select("id").where("projectId", "in", projectIds)),
                eb("paymentPlanId", "in", eb.selectFrom("paymentPlans").select("id").where("projectId", "in", projectIds)),
              ]),
            )
            .executeTakeFirst() as Promise<{ n: string } | undefined>,
        )
      : 0;
    const commissions = await count(trx.selectFrom("commissions").select((eb) => eb.fn.countAll().as("n")).where("payerDeveloperId", "=", id).executeTakeFirst() as Promise<{ n: string } | undefined>);
    const documents = await count(
      trx
        .selectFrom("documents")
        .select((eb) => eb.fn.countAll().as("n"))
        .where((eb) =>
          eb.or([
            eb.and([eb("ownerType", "=", "developer"), eb("ownerId", "=", id)]),
            ...(has ? [eb.and([eb("ownerType", "=", "project"), eb("ownerId", "in", projectIds)])] : []),
          ]),
        )
        .executeTakeFirst() as Promise<{ n: string } | undefined>,
    );
    const blockers = [deals && `${deals} deals`, commissions && `${commissions} commissions`, documents && `${documents} documents`].filter(Boolean);
    if (blockers.length) throw new DomainError("developer_in_use", blockers.join(", "));

    if (has) {
      await trx.updateTable("marketingCampaigns").set({ projectId: null }).where("projectId", "in", projectIds).execute();
      await trx.updateTable("marketingLeads").set({ projectId: null }).where("projectId", "in", projectIds).execute();
      await trx.deleteFrom("paymentPlans").where("projectId", "in", projectIds).execute();
      await trx.deleteFrom("projectUnits").where("projectId", "in", projectIds).execute();
      await trx.deleteFrom("projectCommissionRules").where("projectId", "in", projectIds).execute();
      await trx.deleteFrom("projects").where("id", "in", projectIds).execute();
    }
    await trx.updateTable("buildings").set({ developerId: null }).where("developerId", "=", id).execute();
    await trx.deleteFrom("developers").where("id", "=", id).execute();
    await audit(trx, user, "delete", "developer", id, { old: { ...dev, projects: projectIds.length } });
  });
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export type ProjectInput = {
  developerId: string;
  communityId?: string;
  name: string;
  nameAr?: string;
  reraProjectNumber?: string;
  escrowAccountNumber?: string;
  escrowBank?: string;
  status: ProjectStatus;
  launchDate?: string;
  expectedHandover?: string;
  constructionPct?: number;
  startingPrice?: number;
};

function projectValues(p: ProjectInput) {
  return {
    developerId: p.developerId,
    communityId: p.communityId ?? null,
    name: p.name,
    nameAr: p.nameAr ?? null,
    reraProjectNumber: p.reraProjectNumber ?? null,
    escrowAccountNumber: p.escrowAccountNumber ?? null,
    escrowBank: p.escrowBank ?? null,
    status: p.status,
    launchDate: p.launchDate ?? null,
    expectedHandover: p.expectedHandover ?? null,
    constructionPct: p.constructionPct === undefined ? null : String(p.constructionPct),
    startingPrice: p.startingPrice === undefined ? null : String(p.startingPrice),
  };
}

export async function listProjects(filters: { developerId?: string; q?: string; inStock?: boolean } = {}) {
  let q = getDb()
    .selectFrom("projects")
    .innerJoin("developers", "developers.id", "projects.developerId")
    .leftJoin("communities", "communities.id", "projects.communityId")
    .select([
      "projects.id",
      "projects.name",
      "projects.nameAr",
      "projects.status",
      "projects.expectedHandover",
      "projects.constructionPct",
      "projects.startingPrice",
      "developers.name as developerName",
      "communities.name as communityName",
      "communities.nameAr as communityNameAr",
      sql<boolean>`projects.cover_key is not null`.as("hasCover"),
      "projects.coverFocusX",
      "projects.coverFocusY",
    ])
    .select((eb) => [
      eb
        .selectFrom("projectUnits")
        .select(eb.fn.countAll<string>().as("n"))
        .whereRef("projectUnits.projectId", "=", "projects.id")
        .where("projectUnits.status", "in", ["on_hold", "reserved", "booked"])
        .as("reservedCount"),
      eb
        .selectFrom("projectUnits")
        .select(eb.fn.countAll<string>().as("n"))
        .whereRef("projectUnits.projectId", "=", "projects.id")
        .where("projectUnits.status", "=", "sold")
        .as("soldCount"),
      eb.selectFrom("projectUnits").select(eb.fn.countAll<string>().as("n")).whereRef("projectUnits.projectId", "=", "projects.id").as("unitCount"),
      eb
        .selectFrom("projectUnits")
        .select(eb.fn.countAll<string>().as("n"))
        .whereRef("projectUnits.projectId", "=", "projects.id")
        .where("projectUnits.status", "=", "available")
        .as("availableCount"),
      eb
        .selectFrom("projectUnits")
        .select((sub) => sub.fn.min("projectUnits.price").as("p"))
        .whereRef("projectUnits.projectId", "=", "projects.id")
        .where("projectUnits.status", "=", "available")
        .as("fromPrice"),
    ]);
  if (filters.developerId) q = q.where("projects.developerId", "=", filters.developerId);
  if (filters.q) {
    const like = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("projects.name", "ilike", like), eb("projects.nameAr", "ilike", like), eb("developers.name", "ilike", like), eb("communities.name", "ilike", like)]));
  }
  if (filters.inStock)
    q = q.where((eb) =>
      eb.exists(eb.selectFrom("projectUnits").select("projectUnits.id").whereRef("projectUnits.projectId", "=", "projects.id").where("projectUnits.status", "=", "available")),
    );
  return q.orderBy("projects.name").execute();
}

export async function getProject(id: string) {
  return getDb()
    .selectFrom("projects")
    .innerJoin("developers", "developers.id", "projects.developerId")
    .leftJoin("communities", "communities.id", "projects.communityId")
    .selectAll("projects")
    .select([
      "developers.name as developerName",
      "developers.defaultCommissionPct",
      "developers.defaultEligibilityPct",
      "communities.name as communityName",
      "communities.nameAr as communityNameAr",
    ])
    .where("projects.id", "=", id)
    .executeTakeFirst();
}

export async function createProject(user: CurrentUser, input: ProjectInput): Promise<string> {
  requireManage(user);
  return withActor(user, async (trx) => {
    const row = await trx.insertInto("projects").values(projectValues(input)).returning("id").executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "project", row.id, { new: input });
    return row.id;
  });
}

export async function updateProject(user: CurrentUser, id: string, input: ProjectInput) {
  requireManage(user);
  await withActor(user, async (trx) => {
    const old = await trx.selectFrom("projects").selectAll().where("id", "=", id).executeTakeFirst();
    if (!old) throw new DomainError("not_found");
    await trx.updateTable("projects").set(projectValues(input)).where("id", "=", id).execute();
    await audit(trx, user, "update", "project", id, { old, new: input });
  });
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

export type UnitInput = {
  unitNumber: string;
  propertyType: PropertyType;
  bedrooms?: number;
  sizeSqft?: number;
  floor?: string;
  view?: string;
  price: number;
};

export async function listUnits(projectId: string, status?: InventoryStatus) {
  return getDb()
    .selectFrom("projectUnits")
    .selectAll()
    .where("projectId", "=", projectId)
    .$if(!!status, (qb) => qb.where("status", "=", status!))
    .orderBy(sql`length(unit_number)`)
    .orderBy("unitNumber")
    .execute();
}

/** Units that can start an off-plan deal: available, or on hold. */
export async function listUnitsForDeal(projectId: string) {
  return getDb()
    .selectFrom("projectUnits")
    .select(["id", "unitNumber", "price", "bedrooms", "propertyType", "status"])
    .where("projectId", "=", projectId)
    .where("status", "in", ["available", "on_hold"])
    .orderBy(sql`length(unit_number)`)
    .orderBy("unitNumber")
    .execute();
}

/** Adds units, or updates price and details of units that already exist (a new developer price list). */
export async function upsertUnits(user: CurrentUser, projectId: string, units: UnitInput[]): Promise<number> {
  requireManage(user);
  if (units.length === 0) return 0;
  const priceListDate = todayInDubai();
  return withActor(user, async (trx) => {
    for (const u of units) {
      const update = {
        propertyType: u.propertyType,
        bedrooms: u.bedrooms ?? null,
        sizeSqft: u.sizeSqft === undefined ? null : String(u.sizeSqft),
        floor: u.floor ?? null,
        view: u.view ?? null,
        price: String(u.price),
        priceListDate,
      };
      await trx
        .insertInto("projectUnits")
        .values({ projectId, unitNumber: u.unitNumber, ...update })
        .onConflict((oc) => oc.columns(["projectId", "unitNumber"]).doUpdateSet(update))
        .execute();
    }
    await audit(trx, user, "insert", "project", projectId, { new: { unitsImported: units.length } });
    return units.length;
  });
}

const TYPE_WORDS: Record<string, PropertyType> = {
  apartment: "apartment",
  apt: "apartment",
  flat: "apartment",
  villa: "villa",
  townhouse: "townhouse",
  th: "townhouse",
  penthouse: "penthouse",
  ph: "penthouse",
  duplex: "duplex",
  plot: "plot",
  office: "office",
  retail: "retail",
  shop: "retail",
  warehouse: "warehouse",
};

/**
 * Parses rows pasted from a developer price list: unit, type, bedrooms, size, floor, view, price.
 * Tab- or comma-separated (commas inside numbers are fine when tab-separated). Header rows are skipped.
 * Returns the units and the 1-based line numbers that could not be read.
 */
export function parseUnitRows(textInput: string): { units: UnitInput[]; badLines: number[] } {
  const units: UnitInput[] = [];
  const badLines: number[] = [];
  textInput.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = (line.includes("\t") ? line.split("\t") : line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map((c) => c.trim().replace(/^"|"$/g, ""));
    const [unitNumber, typeRaw, bedsRaw, sizeRaw, floor, view, priceRaw] = cells;
    const toNum = (v?: string) => (v ? Number(v.replace(/[,\s]|aed/gi, "")) : NaN);
    const price = toNum(priceRaw);
    if (!unitNumber || !Number.isFinite(price) || price <= 0) {
      if (i > 0 || !/unit/i.test(line)) badLines.push(i + 1);
      return;
    }
    const typeKey = (typeRaw ?? "").toLowerCase().replace(/[^a-z]/g, "");
    const beds = /studio/i.test(bedsRaw ?? "") ? 0 : parseInt(bedsRaw ?? "", 10);
    const size = toNum(sizeRaw);
    units.push({
      unitNumber,
      propertyType: TYPE_WORDS[typeKey] ?? "apartment",
      bedrooms: Number.isFinite(beds) ? beds : undefined,
      sizeSqft: Number.isFinite(size) && size > 0 ? size : undefined,
      floor: floor || undefined,
      view: view || undefined,
      price,
    });
  });
  return { units, badLines };
}

const HOLD_HOURS = 72;

/** Hold, release or withdraw a unit. Booked and sold units change only through deals. */
export async function setUnitStatus(user: CurrentUser, unitId: string, action: "hold" | "release" | "withdraw") {
  const unit = await getDb().selectFrom("projectUnits").select(["id", "status", "projectId"]).where("id", "=", unitId).executeTakeFirst();
  if (!unit) throw new DomainError("not_found");
  if (action === "hold") {
    if (!can(user, "manageDeals") && !can(user, "manageProjects")) throw new DomainError("forbidden");
    if (unit.status !== "available") throw new DomainError("unit_not_available");
  } else {
    requireManage(user);
    if (!["available", "on_hold", "withdrawn"].includes(unit.status)) throw new DomainError("unit_has_live_deal");
  }
  const status: InventoryStatus = action === "hold" ? "on_hold" : action === "release" ? "available" : "withdrawn";
  const holdUntil = action === "hold" ? new Date(Date.now() + HOLD_HOURS * 3600_000) : null;
  await withActor(user, async (trx) => {
    await trx.updateTable("projectUnits").set({ status, holdUntil }).where("id", "=", unitId).execute();
    await audit(trx, user, "update", "project_unit", unitId, { old: { status: unit.status }, new: { status, holdUntil } });
  });
}

/** Daily job: holds that ran out go back to available. */
export async function releaseExpiredHolds(): Promise<number> {
  const r = await getDb()
    .updateTable("projectUnits")
    .set({ status: "available", holdUntil: null })
    .where("status", "=", "on_hold")
    .where("holdUntil", "<", new Date())
    .executeTakeFirst();
  return Number(r.numUpdatedRows);
}

// ---------------------------------------------------------------------------
// Payment plans
// ---------------------------------------------------------------------------

export type MilestoneInput = {
  label: string;
  percent: number;
  trigger: MilestoneTrigger;
  triggerDate?: string;
  triggerMonths?: number;
  triggerConstructionPct?: number;
};

export async function listPaymentPlans(projectId: string) {
  const db = getDb();
  const plans = await db.selectFrom("paymentPlans").selectAll().where("projectId", "=", projectId).orderBy("name").execute();
  if (plans.length === 0) return [];
  const milestones = await db
    .selectFrom("paymentPlanMilestones")
    .selectAll()
    .where(
      "paymentPlanId",
      "in",
      plans.map((p) => p.id),
    )
    .orderBy("seq")
    .execute();
  return plans.map((p) => ({ ...p, milestones: milestones.filter((m) => m.paymentPlanId === p.id) }));
}

export async function createPaymentPlan(user: CurrentUser, projectId: string, name: string, milestones: MilestoneInput[]) {
  requireManage(user);
  if (milestones.length === 0) throw new DomainError("plan_must_total_100", "0");
  assertPlanTotals100(milestones);
  for (const m of milestones) {
    if (m.trigger === "fixed_date" && !m.triggerDate) throw new DomainError("invalid_input", m.label);
    if ((m.trigger === "months_after_booking" || m.trigger === "months_after_handover") && m.triggerMonths === undefined)
      throw new DomainError("invalid_input", m.label);
    if (m.trigger === "construction_percent" && m.triggerConstructionPct === undefined) throw new DomainError("invalid_input", m.label);
  }
  await withActor(user, async (trx) => {
    const plan = await trx.insertInto("paymentPlans").values({ projectId, name }).returning("id").executeTakeFirstOrThrow();
    await trx
      .insertInto("paymentPlanMilestones")
      .values(
        milestones.map((m, i) => ({
          paymentPlanId: plan.id,
          seq: i + 1,
          label: m.label,
          percent: String(m.percent),
          trigger: m.trigger,
          triggerDate: m.triggerDate ?? null,
          triggerMonths: m.triggerMonths ?? null,
          triggerConstructionPct: m.triggerConstructionPct === undefined ? null : String(m.triggerConstructionPct),
        })),
      )
      .execute();
    await audit(trx, user, "insert", "payment_plan", plan.id, { new: { projectId, name, milestones } });
  });
}

export async function setPaymentPlanActive(user: CurrentUser, planId: string, isActive: boolean) {
  requireManage(user);
  await withActor(user, async (trx) => {
    await trx.updateTable("paymentPlans").set({ isActive }).where("id", "=", planId).execute();
    await audit(trx, user, "update", "payment_plan", planId, { new: { isActive } });
  });
}

// ---------------------------------------------------------------------------
// Commission rules
// ---------------------------------------------------------------------------

export type CommissionRuleInput = {
  commissionPct: number;
  extraIncentiveAmount?: number;
  eligibilityPct: number;
  validFrom: string;
  validTo?: string;
  notes?: string;
};

export async function listCommissionRules(projectId: string) {
  return getDb().selectFrom("projectCommissionRules").selectAll().where("projectId", "=", projectId).orderBy("validFrom", "desc").execute();
}

export async function addCommissionRule(user: CurrentUser, projectId: string, input: CommissionRuleInput) {
  requireManage(user);
  await withActor(user, async (trx) => {
    const row = await trx
      .insertInto("projectCommissionRules")
      .values({
        projectId,
        commissionPct: String(input.commissionPct),
        extraIncentiveAmount: String(input.extraIncentiveAmount ?? 0),
        eligibilityPct: String(input.eligibilityPct),
        validFrom: input.validFrom,
        validTo: input.validTo ?? null,
        notes: input.notes ?? null,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "project_commission_rule", row.id, { new: { projectId, ...input } });
  });
}

/**
 * The commission terms that apply to a booking on `date`: the project's rule valid on that date,
 * otherwise the developer's defaults. Returns null when neither is set.
 */
export async function commissionTermsFor(projectId: string, date: string) {
  const rule = await getDb()
    .selectFrom("projectCommissionRules")
    .select(["commissionPct", "extraIncentiveAmount", "eligibilityPct"])
    .where("projectId", "=", projectId)
    .where("validFrom", "<=", date)
    .where((eb) => eb.or([eb("validTo", "is", null), eb("validTo", ">=", date)]))
    .orderBy("validFrom", "desc")
    .executeTakeFirst();
  if (rule) return rule;
  const dev = await getDb()
    .selectFrom("projects")
    .innerJoin("developers", "developers.id", "projects.developerId")
    .select(["developers.defaultCommissionPct", "developers.defaultEligibilityPct"])
    .where("projects.id", "=", projectId)
    .executeTakeFirst();
  if (!dev?.defaultCommissionPct) return null;
  return { commissionPct: dev.defaultCommissionPct, extraIncentiveAmount: "0", eligibilityPct: dev.defaultEligibilityPct ?? "0" };
}

const COVER_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_COVER_BYTES = 10 * 1024 * 1024;

/** Sets (or replaces) a project's cover photo. */
export async function setProjectCover(user: CurrentUser, projectId: string, file: File) {
  if (!can(user, "manageProjects")) throw new DomainError("forbidden");
  if (file.size === 0) throw new DomainError("file_required");
  if (!COVER_TYPES.includes(file.type)) throw new DomainError("invalid_input", "photo type");
  if (file.size > MAX_COVER_BYTES) throw new DomainError("file_too_large");
  const key = await putObject(Buffer.from(await file.arrayBuffer()), { encrypt: false, contentType: file.type });
  await withActor(user, async (trx) => {
    const done = await trx.updateTable("projects").set({ coverKey: key, coverMime: file.type, coverFocusX: null, coverFocusY: null }).where("id", "=", projectId).executeTakeFirst();
    if (!done.numUpdatedRows) throw new DomainError("not_found");
    await audit(trx, user, "update", "projects", projectId, { new: { cover: true } });
  });
}

/** CSS object-position for a cover photo; the default keeps the bottom (a tower's base) in view. */
export function coverPosition(p: { coverFocusX?: number | null; coverFocusY?: number | null }) {
  return `${p.coverFocusX ?? 50}% ${p.coverFocusY ?? 100}%`;
}

/** Saves which part of the cover photo stays in view when it is cropped. */
export async function setProjectCoverFocus(user: CurrentUser, projectId: string, x: number, y: number) {
  if (!can(user, "manageProjects")) throw new DomainError("forbidden");
  const fx = Math.round(Math.min(100, Math.max(0, x)));
  const fy = Math.round(Math.min(100, Math.max(0, y)));
  await withActor(user, async (trx) => {
    const done = await trx.updateTable("projects").set({ coverFocusX: fx, coverFocusY: fy }).where("id", "=", projectId).executeTakeFirst();
    if (!done.numUpdatedRows) throw new DomainError("not_found");
    await audit(trx, user, "update", "projects", projectId, { new: { coverFocus: [fx, fy] } });
  });
}

export async function projectCover(projectId: string) {
  return getDb().selectFrom("projects").select(["coverKey", "coverMime"]).where("id", "=", projectId).where("coverKey", "is not", null).executeTakeFirst();
}

/** Every project with its developer and whether it has a cover photo, for matching photo files to projects. */
export async function projectsForPhotos() {
  return getDb()
    .selectFrom("projects")
    .innerJoin("developers", "developers.id", "projects.developerId")
    .select(["projects.id", "projects.name", "developers.name as developerName", sql<boolean>`projects.cover_key is not null`.as("hasCover")])
    .orderBy("projects.name")
    .execute();
}

/** Units of a project grouped by type: how many of each are available and the lowest available price. */
export async function projectPreview(projectId: string) {
  const project = await getProject(projectId);
  if (!project) return null;
  const db = getDb();
  const [types, counts, plans] = await Promise.all([
    db
      .selectFrom("projectUnits")
      .select(["propertyType", "bedrooms", sql<number>`count(*)::int`.as("n"), sql<string>`min(price)`.as("fromPrice")])
      .where("projectId", "=", projectId)
      .where("status", "=", "available")
      .groupBy(["propertyType", "bedrooms"])
      .orderBy("propertyType")
      .orderBy("bedrooms")
      .execute(),
    db.selectFrom("projectUnits").select(["status", sql<number>`count(*)::int`.as("n")]).where("projectId", "=", projectId).groupBy("status").execute(),
    db.selectFrom("paymentPlans").select(["id", "name"]).where("projectId", "=", projectId).where("isActive", "=", true).orderBy("name").execute(),
  ]);
  const by = Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<Record<InventoryStatus, number>>;
  return { project, types, plans, stock: unitStock(by) };
}

/** Available / reserved (held, reserved or booked) / sold, from counts by status. Withdrawn units are left out. */
export function unitStock(by: Partial<Record<InventoryStatus, number>>) {
  const available = by.available ?? 0;
  const reserved = (by.on_hold ?? 0) + (by.reserved ?? 0) + (by.booked ?? 0);
  const sold = by.sold ?? 0;
  return { available, reserved, sold, total: available + reserved + sold };
}
