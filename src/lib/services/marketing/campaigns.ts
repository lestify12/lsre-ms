import "server-only";
import { sql } from "kysely";
import type { CampaignObjective, CampaignPlatform, CampaignStatus } from "../../db-types";
import { audit, getDb, withActor, type Trx } from "../../db";
import { can, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";
import { providers } from "../../marketing/providers";
import { activityFor, logActivity } from "./common";
import { approvalsForItem, requestMarketingApproval } from "./approvals";
import { canViewContent } from "./content";

/**
 * Campaign manager. Marketing agents prepare drafts; a Director or Admin approves them before they are
 * ready for publishing. Activation and spend are simulated: the mock Ads provider creates nothing in Ads Manager.
 * Budget changes on an approved campaign go through approval as their own request.
 */

export const CAMPAIGN_OBJECTIVES = ["lead_generation", "property_promotion", "whatsapp_inquiries", "website_traffic", "brand_awareness"] as const satisfies readonly CampaignObjective[];
export const CAMPAIGN_PLATFORMS = ["instagram", "facebook", "instagram_facebook", "whatsapp"] as const satisfies readonly CampaignPlatform[];
export const CAMPAIGN_STATUSES = ["draft", "pending_approval", "approved", "active", "paused", "completed", "rejected"] as const satisfies readonly CampaignStatus[];

export type CampaignInput = {
  name: string;
  objective: CampaignObjective;
  platform: CampaignPlatform;
  listingId?: string;
  projectId?: string;
  targetProperty?: string;
  audience?: string;
  dailyBudget: number;
  totalBudget: number;
  startDate: string;
  endDate: string;
};

function campaignValues(input: CampaignInput) {
  if (input.totalBudget < input.dailyBudget) throw new DomainError("budget_total_below_daily");
  if (input.endDate < input.startDate) throw new DomainError("invalid_input", "dates");
  return {
    name: input.name.trim(),
    objective: input.objective,
    platform: input.platform,
    listingId: input.listingId ?? null,
    projectId: input.projectId ?? null,
    targetProperty: input.targetProperty?.trim() || null,
    audience: input.audience?.trim() || null,
    dailyBudget: String(input.dailyBudget),
    totalBudget: String(input.totalBudget),
    startDate: input.startDate,
    endDate: input.endDate,
  };
}

function assertCanView(user: CurrentUser) {
  if (!canViewContent(user)) throw new DomainError("forbidden");
}

function assertCanEdit(user: CurrentUser, createdBy: string) {
  if (!can(user, "manageMarketingContent")) throw new DomainError("forbidden");
  if (createdBy !== user.id && !can(user, "manageAllMarketingContent")) throw new DomainError("forbidden");
}

async function loadCampaign(trx: Trx, id: string) {
  const c = await trx.selectFrom("marketingCampaigns").selectAll().where("id", "=", id).where("deletedAt", "is", null).forUpdate().executeTakeFirst();
  if (!c) throw new DomainError("not_found");
  return c;
}

export async function listCampaigns(user: CurrentUser, filters: { status?: CampaignStatus; objective?: CampaignObjective; q?: string }) {
  assertCanView(user);
  let q = getDb()
    .selectFrom("marketingCampaigns as c")
    .innerJoin("users as u", "u.id", "c.createdBy")
    .leftJoin("users as a", "a.id", "c.approvedBy")
    .select([
      "c.id",
      "c.reference",
      "c.name",
      "c.objective",
      "c.platform",
      "c.status",
      "c.dailyBudget",
      "c.totalBudget",
      "c.startDate",
      "c.endDate",
      "u.fullName as createdByName",
      "a.fullName as approvedByName",
      (eb) => eb.selectFrom("campaignAnalytics as ca").select((e) => e.fn.coalesce(e.fn.sum<string>("ca.spend"), sql<string>`0`).as("s")).whereRef("ca.campaignId", "=", "c.id").as("spend"),
      (eb) => eb.selectFrom("marketingLeads as l").select((e) => e.fn.countAll<string>().as("n")).whereRef("l.campaignId", "=", "c.id").where("l.deletedAt", "is", null).as("leads"),
    ])
    .where("c.deletedAt", "is", null)
    .orderBy("c.startDate", "desc")
    .limit(200);
  if (filters.status) q = q.where("c.status", "=", filters.status);
  if (filters.objective) q = q.where("c.objective", "=", filters.objective);
  if (filters.q) {
    const like = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("c.name", "ilike", like), eb("c.reference", "ilike", like), eb("c.targetProperty", "ilike", like)]));
  }
  return q.execute();
}

export async function getCampaign(user: CurrentUser, id: string) {
  assertCanView(user);
  const c = await getDb()
    .selectFrom("marketingCampaigns as c")
    .innerJoin("users as u", "u.id", "c.createdBy")
    .leftJoin("users as a", "a.id", "c.approvedBy")
    .leftJoin("listings as li", "li.id", "c.listingId")
    .leftJoin("projects as p", "p.id", "c.projectId")
    .selectAll("c")
    .select(["u.fullName as createdByName", "a.fullName as approvedByName", "li.reference as listingReference", "li.titleEn as listingTitle", "p.name as projectName"])
    .where("c.id", "=", id)
    .where("c.deletedAt", "is", null)
    .executeTakeFirst();
  if (!c) return null;
  const [totals, leads, posts, approvals, activity] = await Promise.all([
    getDb()
      .selectFrom("campaignAnalytics")
      .select((eb) => [
        eb.fn.coalesce(eb.fn.sum<string>("impressions"), sql<string>`0`).as("impressions"),
        eb.fn.coalesce(eb.fn.sum<string>("clicks"), sql<string>`0`).as("clicks"),
        eb.fn.coalesce(eb.fn.sum<string>("leads"), sql<string>`0`).as("leads"),
        eb.fn.coalesce(eb.fn.sum<string>("spend"), sql<string>`0`).as("spend"),
        sql<boolean | null>`bool_or(is_demo)`.as("isDemo"),
      ])
      .where("campaignId", "=", id)
      .executeTakeFirstOrThrow(),
    getDb()
      .selectFrom("marketingLeads")
      .select(["id", "reference", "fullName", "status", "createdAt"])
      .where("campaignId", "=", id)
      .where("deletedAt", "is", null)
      .orderBy("createdAt", "desc")
      .limit(20)
      .execute(),
    getDb()
      .selectFrom("marketingPosts")
      .select(["id", "title", "status", "scheduledAt"])
      .where("campaignId", "=", id)
      .where("deletedAt", "is", null)
      .orderBy("scheduledAt", "desc")
      .execute(),
    approvalsForItem({ campaignId: id }),
    activityFor("campaign", id, 40),
  ]);
  const canEdit = can(user, "manageMarketingContent") && (c.createdBy === user.id || can(user, "manageAllMarketingContent"));
  return { ...c, totals, leads, posts, approvals, activity, canEdit };
}

export async function createCampaign(user: CurrentUser, input: CampaignInput & { submit?: boolean; note?: string }): Promise<string> {
  if (!can(user, "manageMarketingContent")) throw new DomainError("forbidden");
  const values = campaignValues(input);
  return withActor(user, async (trx) => {
    const row = await trx
      .insertInto("marketingCampaigns")
      .values({ ...values, reference: sql<string>`'C-' || lpad(nextval('marketing_campaign_ref_seq')::text, 6, '0')`, createdBy: user.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await logActivity(trx, user, "campaign", row.id, "created");
    await audit(trx, user, "insert", "marketing_campaign", row.id, { new: values });
    if (input.submit) await submitInTrx(trx, user, row.id, input.note);
    return row.id;
  });
}

export async function updateCampaign(user: CurrentUser, id: string, input: CampaignInput) {
  const values = campaignValues(input);
  await withActor(user, async (trx) => {
    const c = await loadCampaign(trx, id);
    assertCanEdit(user, c.createdBy);
    if (c.status !== "draft" && c.status !== "rejected") throw new DomainError("marketing_not_editable");
    await trx.updateTable("marketingCampaigns").set({ ...values, status: "draft", updatedBy: user.id }).where("id", "=", id).execute();
    await logActivity(trx, user, "campaign", id, "updated");
    await audit(trx, user, "update", "marketing_campaign", id, { new: values });
  });
}

async function submitInTrx(trx: Trx, user: CurrentUser, id: string, note?: string) {
  const c = await loadCampaign(trx, id);
  assertCanEdit(user, c.createdBy);
  if (c.status !== "draft" && c.status !== "rejected") throw new DomainError("marketing_invalid_transition");
  await trx.updateTable("marketingCampaigns").set({ status: "pending_approval", updatedBy: user.id }).where("id", "=", id).execute();
  await requestMarketingApproval(trx, user, {
    kind: "campaign",
    campaignId: id,
    summary: `${c.reference} · ${c.name}`,
    payload: { dailyBudget: Number(c.dailyBudget), totalBudget: Number(c.totalBudget), startDate: c.startDate, endDate: c.endDate },
    note: note ?? null,
  });
  await logActivity(trx, user, "campaign", id, "submitted");
}

export async function submitCampaign(user: CurrentUser, id: string, note?: string) {
  await withActor(user, (trx) => submitInTrx(trx, user, id, note));
}

/** approved → active (simulated), active ↔ paused, active/paused → completed. */
export async function setCampaignState(user: CurrentUser, id: string, to: "active" | "paused" | "completed") {
  await withActor(user, async (trx) => {
    const c = await loadCampaign(trx, id);
    assertCanEdit(user, c.createdBy);
    const allowed: Record<typeof to, CampaignStatus[]> = { active: ["approved", "paused"], paused: ["active"], completed: ["active", "paused"] };
    if (!allowed[to].includes(c.status)) throw new DomainError("marketing_invalid_transition");
    let externalCampaignId = c.externalCampaignId;
    if (to === "active" && !externalCampaignId) {
      const result = await providers().ads().createCampaign({ name: c.name, objective: c.objective, dailyBudget: Number(c.dailyBudget) });
      if (!result.ok) throw new DomainError("invalid_input", result.error);
      externalCampaignId = result.externalCampaignId;
    }
    await trx
      .updateTable("marketingCampaigns")
      .set({ status: to, externalCampaignId, activatedAt: to === "active" && !c.activatedAt ? sql`now()` : c.activatedAt, updatedBy: user.id })
      .where("id", "=", id)
      .execute();
    await logActivity(trx, user, "campaign", id, to === "active" ? (c.status === "paused" ? "resumed" : "activated") : to, { simulated: true });
  });
}

/** Asks to change the budget of an approved, active or paused campaign. Applied when approved. */
export async function requestBudgetChange(user: CurrentUser, id: string, input: { dailyBudget: number; totalBudget: number; note?: string }) {
  if (input.totalBudget < input.dailyBudget) throw new DomainError("budget_total_below_daily");
  await withActor(user, async (trx) => {
    const c = await loadCampaign(trx, id);
    assertCanEdit(user, c.createdBy);
    if (!["approved", "active", "paused"].includes(c.status)) throw new DomainError("marketing_invalid_transition");
    if (Number(c.dailyBudget) === input.dailyBudget && Number(c.totalBudget) === input.totalBudget) throw new DomainError("invalid_input", "unchanged");
    const payload = {
      old: { dailyBudget: Number(c.dailyBudget), totalBudget: Number(c.totalBudget) },
      new: { dailyBudget: input.dailyBudget, totalBudget: input.totalBudget },
    };
    await requestMarketingApproval(trx, user, { kind: "budget_change", campaignId: id, summary: `${c.reference} · ${c.name}`, payload, note: input.note ?? null });
    await logActivity(trx, user, "campaign", id, "budget_change_requested", payload);
  });
}

export async function deleteCampaign(user: CurrentUser, id: string) {
  await withActor(user, async (trx) => {
    const c = await loadCampaign(trx, id);
    assertCanEdit(user, c.createdBy);
    if (c.status !== "draft" && c.status !== "rejected") throw new DomainError("marketing_not_editable");
    await trx.updateTable("marketingCampaigns").set({ deletedAt: sql`now()`, updatedBy: user.id }).where("id", "=", id).execute();
    await logActivity(trx, user, "campaign", id, "deleted");
    await audit(trx, user, "delete", "marketing_campaign", id, { old: { name: c.name } });
  });
}

/** Listings and projects a campaign or lead can point at. */
export async function propertyOptions() {
  const [listings, projects] = await Promise.all([
    getDb()
      .selectFrom("listings")
      .select(["id", "reference", "titleEn"])
      .where("status", "in", ["active", "draft"])
      .orderBy("reference", "desc")
      .limit(200)
      .execute(),
    getDb().selectFrom("projects").select(["id", "name"]).orderBy("name").limit(200).execute(),
  ]);
  return { listings, projects };
}
