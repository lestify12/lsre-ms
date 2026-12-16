import "server-only";
import { sql, type Selectable } from "kysely";
import type {
  CommissionPayer,
  DealPartyRole,
  DealStage,
  Deals,
  DealType,
  FinanceType,
  InventoryStatus,
  ListingStatus,
  PaymentKind,
  PaymentMethod,
  ReraForm,
  SplitBeneficiary,
} from "../db-types";
import { audit, getDb, withActor, type Trx } from "../db";
import { brnExpired, can, decidesDirectly, recordScope, type CurrentUser } from "../auth/permissions";
import { assertSplitsTotal100, commissionAmounts, defaultSplits, splitAmounts } from "../domain/commission";
import { allowedNextStages, checklistFor, EXIT_STAGE, firstStage, TERMINAL_STAGES } from "../domain/deal-stages";
import { fromFils, toFils } from "../domain/money";
import { buildSchedule, paidPercent } from "../domain/payment-schedule";
import { DomainError } from "../errors";
import { todayInDubai } from "../format";
import { canAccessDeal } from "./access";
import { requestApproval, type ApprovalContext } from "./approvals";
import { canAccessContact } from "./contacts";
import { feeRuleOr } from "./fee-rules";
import { commissionTermsFor } from "./projects";

const PAGE_SIZE = 50;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export type DealListView = "open" | "closed" | "lost";

/** Deals the user may open: agents and sales managers see their team's deals and any they work on; others all. */
export function visibleDeals(user: CurrentUser) {
  const db = getDb();
  const scope = recordScope(user);
  return db.selectFrom("deals").$if(scope !== "all", (qb) =>
    qb.where((eb) =>
      eb.or([
        eb.exists(eb.selectFrom("dealAgents").select("userId").whereRef("dealAgents.dealId", "=", "deals.id").where("dealAgents.userId", "=", user.id)),
        ...(scope === "team" && user.teamId ? [eb("deals.teamId", "=", user.teamId)] : []),
      ]),
    ),
  );
}

export const subjectSelect = sql<string>`coalesce(
  (select concat_ws(' ', b.name, p.unit_number) from properties p left join buildings b on b.id = p.building_id where p.id = deals.property_id),
  (select concat_ws(' ', pr.name, u.unit_number) from project_units u join projects pr on pr.id = u.project_id where u.id = deals.project_unit_id))`;

const buyerSelect = sql<string | null>`(select string_agg(c.full_name, ', ' order by c.full_name) from deal_parties dp join contacts c on c.id = dp.contact_id where dp.deal_id = deals.id and dp.role = 'buyer')`;

const primaryAgentSelect = sql<string | null>`(select u.full_name from deal_agents da join users u on u.id = da.user_id where da.deal_id = deals.id and da.is_primary)`;

export async function listDeals(user: CurrentUser, filters: { view: DealListView; type?: DealType; stage?: DealStage; q?: string; page?: number }) {
  const page = Math.max(1, filters.page ?? 1);
  let q = visibleDeals(user).select([
    "deals.id",
    "deals.reference",
    "deals.dealType",
    "deals.stage",
    "deals.agreedPrice",
    "deals.expectedCloseDate",
    "deals.updatedAt",
    subjectSelect.as("subject"),
    buyerSelect.as("buyers"),
    primaryAgentSelect.as("agentName"),
  ]);
  if (filters.view === "open") q = q.where("deals.stage", "not in", TERMINAL_STAGES);
  if (filters.view === "closed") q = q.where("deals.stage", "=", "closed");
  if (filters.view === "lost") q = q.where("deals.stage", "in", ["fallen_through", "cancelled"]);
  if (filters.type) q = q.where("deals.dealType", "=", filters.type);
  if (filters.stage) q = q.where("deals.stage", "=", filters.stage);
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("deals.reference", "ilike", term), eb(subjectSelect, "ilike", term), eb(buyerSelect, "ilike", term)]));
  }
  const rows = await q
    .orderBy("deals.updatedAt", "desc")
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE)
    .execute();
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE, page };
}

export async function getDeal(user: CurrentUser, id: string) {
  if (!(await canAccessDeal(user, id))) return undefined;
  return getDb()
    .selectFrom("deals")
    .leftJoin("listings", "listings.id", "deals.listingId")
    .leftJoin("projectUnits", "projectUnits.id", "deals.projectUnitId")
    .leftJoin("projects", "projects.id", "projectUnits.projectId")
    .leftJoin("developers", "developers.id", "projects.developerId")
    .leftJoin("paymentPlans", "paymentPlans.id", "deals.paymentPlanId")
    .leftJoin("coBrokerAgencies", "coBrokerAgencies.id", "deals.coBrokerAgencyId")
    .leftJoin("teams", "teams.id", "deals.teamId")
    .selectAll("deals")
    .select([
      subjectSelect.as("subject"),
      "listings.reference as listingReference",
      "listings.askingPrice",
      "projectUnits.unitNumber",
      "projectUnits.price as unitPrice",
      "projectUnits.status as unitStatus",
      "projects.id as projectId",
      "projects.name as projectName",
      "projects.expectedHandover",
      "projects.escrowAccountNumber",
      "developers.id as developerId",
      "developers.name as developerName",
      "paymentPlans.name as paymentPlanName",
      "coBrokerAgencies.name as coBrokerName",
      "coBrokerAgencies.orn as coBrokerOrn",
      "coBrokerAgencies.contactBrn as coBrokerAgentBrn",
      "teams.name as teamName",
    ])
    .where("deals.id", "=", id)
    .executeTakeFirst();
}

export type Deal = NonNullable<Awaited<ReturnType<typeof getDeal>>>;

export async function dealParties(dealId: string) {
  return getDb()
    .selectFrom("dealParties")
    .innerJoin("contacts", "contacts.id", "dealParties.contactId")
    .select(["dealParties.contactId", "dealParties.role", "dealParties.sharePct", "contacts.fullName", "contacts.primaryPhone"])
    .where("dealParties.dealId", "=", dealId)
    .orderBy("dealParties.role")
    .orderBy("contacts.fullName")
    .execute();
}

export async function dealAgents(dealId: string) {
  return getDb()
    .selectFrom("dealAgents")
    .innerJoin("users", "users.id", "dealAgents.userId")
    .leftJoin("commissionTiers", "commissionTiers.id", "users.commissionTierId")
    .select(["dealAgents.userId", "dealAgents.isPrimary", "users.fullName", "users.brn", "users.brnExpiry", "commissionTiers.agentSharePct"])
    .where("dealAgents.dealId", "=", dealId)
    .orderBy("dealAgents.isPrimary", "desc")
    .execute();
}

/** Checklist items of retired features, kept in the database but no longer shown (KYC was removed). */
const RETIRED_CHECKLIST_ITEMS = ["buyer_kyc", "seller_kyc"];

export async function dealChecklist(dealId: string) {
  return getDb()
    .selectFrom("dealChecklistItems")
    .leftJoin("users", "users.id", "dealChecklistItems.doneBy")
    .select(["dealChecklistItems.id", "dealChecklistItems.stage", "dealChecklistItems.label", "dealChecklistItems.doneAt", "users.fullName as doneByName"])
    .where("dealChecklistItems.dealId", "=", dealId)
    .where("dealChecklistItems.label", "not in", RETIRED_CHECKLIST_ITEMS)
    .execute();
}

export async function dealStageHistory(dealId: string) {
  return getDb()
    .selectFrom("dealStageHistory")
    .leftJoin("users", "users.id", "dealStageHistory.changedBy")
    .select(["dealStageHistory.id", "dealStageHistory.fromStage", "dealStageHistory.toStage", "dealStageHistory.changedAt", "dealStageHistory.note", "users.fullName as changedByName"])
    .where("dealStageHistory.dealId", "=", dealId)
    .orderBy("dealStageHistory.changedAt", "desc")
    .execute();
}

export async function dealForms(dealId: string) {
  return getDb().selectFrom("dealForms").selectAll().where("dealId", "=", dealId).orderBy("form").execute();
}

export async function dealPayments(dealId: string) {
  return getDb()
    .selectFrom("dealPayments")
    .leftJoin("contacts", "contacts.id", "dealPayments.payerContactId")
    .selectAll("dealPayments")
    .select(["contacts.fullName as payerName"])
    .where("dealPayments.dealId", "=", dealId)
    .orderBy(sql`due_date nulls last`)
    .orderBy("dealPayments.createdAt")
    .execute();
}

export async function dealCommissions(dealId: string) {
  const db = getDb();
  const commissions = await db
    .selectFrom("commissions")
    .leftJoin("contacts", "contacts.id", "commissions.payerContactId")
    .leftJoin("developers", "developers.id", "commissions.payerDeveloperId")
    .leftJoin("coBrokerAgencies", "coBrokerAgencies.id", "commissions.payerCoBrokerId")
    .selectAll("commissions")
    .select(["contacts.fullName as payerContactName", "developers.name as payerDeveloperName", "coBrokerAgencies.name as payerCoBrokerName"])
    .where("commissions.dealId", "=", dealId)
    .execute();
  if (commissions.length === 0) return [];
  const splits = await db
    .selectFrom("commissionSplits")
    .leftJoin("users", "users.id", "commissionSplits.userId")
    .leftJoin("coBrokerAgencies", "coBrokerAgencies.id", "commissionSplits.coBrokerId")
    .selectAll("commissionSplits")
    .select(["users.fullName as userName", "coBrokerAgencies.name as coBrokerName"])
    .where(
      "commissionSplits.commissionId",
      "in",
      commissions.map((c) => c.id),
    )
    .execute();
  return commissions.map((c) => ({ ...c, splits: splits.filter((s) => s.commissionId === c.id) }));
}

/** Pending AML reports raised by this deal's payments. */
export async function dealAmlReports(dealId: string) {
  return getDb().selectFrom("amlReports").select(["id", "reason", "status", "createdAt"]).where("dealId", "=", dealId).execute();
}

// ---------------------------------------------------------------------------
// Creating
// ---------------------------------------------------------------------------

export type CoBrokerInput = { name: string; orn?: string; agentBrn?: string; side: "buyer" | "seller" };

export type CreateDealInput = {
  type: DealType;
  leadId?: string;
  listingId?: string;
  projectUnitId?: string;
  paymentPlanId?: string;
  buyerContactId?: string;
  agreedPrice?: number;
  finance?: FinanceType;
  mortgageBank?: string;
  expectedCloseDate?: string;
  coBroker?: CoBrokerInput;
  primaryAgentId?: string;
};

async function findOrCreateCoBroker(trx: Trx, input: CoBrokerInput): Promise<string> {
  if (input.orn) {
    const existing = await trx.selectFrom("coBrokerAgencies").select("id").where("orn", "=", input.orn).executeTakeFirst();
    if (existing) return existing.id;
  }
  const row = await trx
    .insertInto("coBrokerAgencies")
    .values({ name: input.name, orn: input.orn ?? null, contactBrn: input.agentBrn ?? null })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

/** Unit status that follows from an off-plan deal stage. */
function unitStatusFor(stage: DealStage): InventoryStatus | null {
  switch (stage) {
    case "eoi":
    case "unit_reserved":
      return "reserved";
    case "booked":
    case "spa_signed":
    case "oqood_registered":
    case "commission_eligible":
    case "commission_invoiced":
      return "booked";
    case "closed":
      return "sold";
    case "cancelled":
      return "available";
    default:
      return null;
  }
}

/** Listing status that follows from a secondary deal stage, or null to leave it. */
function listingStatusFor(stage: DealStage): ListingStatus | null {
  switch (stage) {
    case "mou_signed":
    case "mortgage_valuation":
    case "noc_obtained":
    case "mortgage_clearance":
    case "transfer_scheduled":
      return "under_offer";
    case "transferred":
    case "closed":
      return "sold";
    default:
      return null;
  }
}

export async function createDeal(user: CurrentUser, input: CreateDealInput): Promise<string> {
  if (!can(user, "manageDeals")) throw new DomainError("forbidden");
  if (input.buyerContactId && !(await canAccessContact(user, input.buyerContactId, "write"))) throw new DomainError("invalid_reference");
  const primaryAgentId = can(user, "assignLeads") && input.primaryAgentId ? input.primaryAgentId : user.id;
  const today = todayInDubai();

  return withActor(user, async (trx) => {
    const agent = await trx.selectFrom("users").select(["id", "teamId", "brn", "brnExpiry", "isActive", "role"]).where("id", "=", primaryAgentId).executeTakeFirst();
    if (!agent?.isActive) throw new DomainError("invalid_reference");
    if ((agent.role === "agent" || agent.role === "sales_manager") && brnExpired(agent, today)) throw new DomainError("agent_brn_expired");

    let propertyId: string | null = null;
    let listingAgentId: string | null = null;
    let price = input.agreedPrice;
    let sellerIds: string[] = [];

    if (input.type === "secondary") {
      if (!input.listingId) throw new DomainError("invalid_input", "listing");
      const listing = await trx.selectFrom("listings").select(["id", "propertyId", "status", "askingPrice", "listingAgentId"]).where("id", "=", input.listingId).executeTakeFirst();
      if (!listing || !["active", "under_offer"].includes(listing.status)) throw new DomainError("invalid_reference");
      propertyId = listing.propertyId;
      listingAgentId = listing.listingAgentId;
      price ??= Number(listing.askingPrice);
      sellerIds = (await trx.selectFrom("propertyOwners").select("contactId").where("propertyId", "=", propertyId).execute()).map((o) => o.contactId);
    } else {
      if (!input.projectUnitId) throw new DomainError("invalid_input", "unit");
      const unit = await trx.selectFrom("projectUnits").select(["id", "status", "price", "projectId"]).where("id", "=", input.projectUnitId).forUpdate().executeTakeFirst();
      if (!unit) throw new DomainError("invalid_reference");
      if (!["available", "on_hold"].includes(unit.status)) throw new DomainError("unit_not_available");
      if (input.paymentPlanId) {
        const plan = await trx.selectFrom("paymentPlans").select("projectId").where("id", "=", input.paymentPlanId).executeTakeFirst();
        if (plan?.projectId !== unit.projectId) throw new DomainError("invalid_reference");
      }
      price ??= Number(unit.price);
    }

    const coBrokerId = input.coBroker ? await findOrCreateCoBroker(trx, input.coBroker) : null;
    const stage = firstStage(input.type);
    const deal = await trx
      .insertInto("deals")
      .values({
        reference: sql<string>`'D-' || lpad(nextval('deal_ref_seq')::text, 6, '0')`,
        dealType: input.type,
        stage,
        leadId: input.leadId ?? null,
        listingId: input.type === "secondary" ? input.listingId! : null,
        propertyId,
        projectUnitId: input.type === "offplan" ? input.projectUnitId! : null,
        paymentPlanId: input.type === "offplan" ? (input.paymentPlanId ?? null) : null,
        agreedPrice: price === undefined ? null : String(price),
        finance: input.finance ?? null,
        mortgageBank: input.mortgageBank ?? null,
        coBrokerAgencyId: coBrokerId,
        coBrokerSide: coBrokerId ? input.coBroker!.side : null,
        teamId: agent.teamId,
        expectedCloseDate: input.expectedCloseDate ?? null,
        createdBy: user.id,
      })
      .returning(["id", "reference"])
      .executeTakeFirstOrThrow();

    await trx.insertInto("dealStageHistory").values({ dealId: deal.id, fromStage: null, toStage: stage, changedBy: user.id }).execute();
    await trx.insertInto("dealAgents").values({ dealId: deal.id, userId: primaryAgentId, isPrimary: true }).execute();
    if (listingAgentId && listingAgentId !== primaryAgentId) {
      await trx.insertInto("dealAgents").values({ dealId: deal.id, userId: listingAgentId, isPrimary: false }).execute();
    }
    if (input.buyerContactId) {
      await trx.insertInto("dealParties").values({ dealId: deal.id, contactId: input.buyerContactId, role: "buyer" }).execute();
    }
    const sellerShare = sellerIds.length > 0 ? fromFils(Math.floor(10000 / sellerIds.length)) : null;
    for (const contactId of sellerIds) {
      if (contactId === input.buyerContactId) continue;
      await trx.insertInto("dealParties").values({ dealId: deal.id, contactId, role: "seller", sharePct: sellerIds.length > 1 ? sellerShare : null }).execute();
    }
    const checklist = checklistFor(input.type);
    if (checklist.length > 0) {
      await trx.insertInto("dealChecklistItems").values(checklist.map((c) => ({ dealId: deal.id, stage: c.stage, label: c.label }))).execute();
    }
    if (input.type === "offplan") {
      await trx.updateTable("projectUnits").set({ status: "reserved", holdUntil: null }).where("id", "=", input.projectUnitId!).execute();
    }
    if (input.leadId) {
      await trx.updateTable("leads").set({ status: "converted", lastActivityAt: new Date() }).where("id", "=", input.leadId).execute();
    }
    await audit(trx, user, "insert", "deal", deal.id, { new: { ...input, reference: deal.reference } });
    return deal.id;
  });
}

// ---------------------------------------------------------------------------
// Changing
// ---------------------------------------------------------------------------

async function requireDealWrite(user: CurrentUser, dealId: string, permission: "manageDeals" | "recordPayments" | "manageCommissions" = "manageDeals") {
  if (!can(user, permission)) throw new DomainError("forbidden");
  if (!(await canAccessDeal(user, dealId, "write"))) throw new DomainError("forbidden");
  const deal = await getDb().selectFrom("deals").selectAll().where("id", "=", dealId).executeTakeFirst();
  if (!deal) throw new DomainError("not_found");
  return deal;
}

export async function updateDealTerms(
  user: CurrentUser,
  dealId: string,
  input: { agreedPrice?: number; finance?: FinanceType; mortgageBank?: string; expectedCloseDate?: string; paymentPlanId?: string },
) {
  const deal = await requireDealWrite(user, dealId);
  if (TERMINAL_STAGES.includes(deal.stage)) throw new DomainError("invalid_stage_transition");
  await withActor(user, async (trx) => {
    const values = {
      agreedPrice: input.agreedPrice === undefined ? null : String(input.agreedPrice),
      finance: input.finance ?? null,
      mortgageBank: input.mortgageBank ?? null,
      expectedCloseDate: input.expectedCloseDate ?? null,
      paymentPlanId: deal.dealType === "offplan" ? (input.paymentPlanId ?? null) : null,
      updatedAt: new Date(),
    };
    await trx.updateTable("deals").set(values).where("id", "=", dealId).execute();
    await audit(trx, user, "update", "deal", dealId, {
      old: { agreedPrice: deal.agreedPrice, finance: deal.finance, expectedCloseDate: deal.expectedCloseDate, paymentPlanId: deal.paymentPlanId },
      new: values,
    });
  });
}

export async function addDealParty(user: CurrentUser, dealId: string, contactId: string, role: DealPartyRole, sharePct?: number) {
  await requireDealWrite(user, dealId);
  if (!(await canAccessContact(user, contactId, "write"))) throw new DomainError("invalid_reference");
  await withActor(user, async (trx) => {
    await trx
      .insertInto("dealParties")
      .values({ dealId, contactId, role, sharePct: sharePct === undefined ? null : String(sharePct) })
      .execute();
    await audit(trx, user, "insert", "deal_party", dealId, { new: { contactId, role, sharePct } });
  });
}

export async function removeDealParty(user: CurrentUser, dealId: string, contactId: string, role: DealPartyRole) {
  await requireDealWrite(user, dealId);
  await withActor(user, async (trx) => {
    await trx.deleteFrom("dealParties").where("dealId", "=", dealId).where("contactId", "=", contactId).where("role", "=", role).execute();
    await audit(trx, user, "delete", "deal_party", dealId, { old: { contactId, role } });
  });
}

export async function addDealAgent(user: CurrentUser, dealId: string, userId: string) {
  await requireDealWrite(user, dealId);
  await withActor(user, async (trx) => {
    const agent = await trx.selectFrom("users").select(["isActive", "brn", "brnExpiry"]).where("id", "=", userId).executeTakeFirst();
    if (!agent?.isActive) throw new DomainError("invalid_reference");
    if (brnExpired(agent, todayInDubai())) throw new DomainError("agent_brn_expired");
    await trx.insertInto("dealAgents").values({ dealId, userId, isPrimary: false }).execute();
    await audit(trx, user, "insert", "deal_agent", dealId, { new: { userId } });
  });
}

export async function removeDealAgent(user: CurrentUser, dealId: string, userId: string) {
  await requireDealWrite(user, dealId);
  await withActor(user, async (trx) => {
    const removed = await trx.deleteFrom("dealAgents").where("dealId", "=", dealId).where("userId", "=", userId).where("isPrimary", "=", false).executeTakeFirst();
    if (Number(removed.numDeletedRows) === 0) throw new DomainError("forbidden");
    await audit(trx, user, "delete", "deal_agent", dealId, { old: { userId } });
  });
}

export async function moveDealStage(user: CurrentUser, dealId: string, to: DealStage, opts: { exitReason?: string; note?: string } = {}) {
  const deal = await requireDealWrite(user, dealId);
  if (!allowedNextStages(deal.dealType, deal.stage).includes(to)) throw new DomainError("invalid_stage_transition");
  const isExit = to === EXIT_STAGE[deal.dealType];
  if (isExit && !opts.exitReason) throw new DomainError("exit_reason_required");

  await withActor(user, async (trx) => {
    await trx
      .updateTable("deals")
      .set({
        stage: to,
        exitReason: isExit ? opts.exitReason! : deal.exitReason,
        closedAt: to === "closed" ? new Date() : null,
      })
      .where("id", "=", dealId)
      .execute();
    if (opts.note) {
      await trx
        .updateTable("dealStageHistory")
        .set({ note: opts.note })
        .where("id", "=", (eb) =>
          eb.selectFrom("dealStageHistory").select("id").where("dealId", "=", dealId).where("toStage", "=", to).orderBy("changedAt", "desc").limit(1),
        )
        .execute();
    }
    if (deal.dealType === "offplan" && deal.projectUnitId) {
      const unitStatus = unitStatusFor(to);
      if (unitStatus) await trx.updateTable("projectUnits").set({ status: unitStatus }).where("id", "=", deal.projectUnitId).execute();
    }
    if (deal.dealType === "secondary" && deal.listingId) {
      const listingStatus = listingStatusFor(to);
      if (listingStatus) {
        await trx.updateTable("listings").set({ status: listingStatus, updatedAt: new Date() }).where("id", "=", deal.listingId).execute();
      } else if (isExit) {
        // The deal fell through: an under-offer listing goes back on the market.
        await trx.updateTable("listings").set({ status: "active", updatedAt: new Date() }).where("id", "=", deal.listingId).where("status", "=", "under_offer").execute();
      }
    }
    await audit(trx, user, "update", "deal", dealId, { old: { stage: deal.stage }, new: { stage: to, ...opts } });
  });
}

export async function toggleChecklistItem(user: CurrentUser, itemId: string, done: boolean) {
  const item = await getDb().selectFrom("dealChecklistItems").select(["dealId"]).where("id", "=", itemId).executeTakeFirst();
  if (!item) throw new DomainError("not_found");
  await requireDealWrite(user, item.dealId);
  await withActor(user, async (trx) => {
    await trx
      .updateTable("dealChecklistItems")
      .set(done ? { doneAt: new Date(), doneBy: user.id } : { doneAt: null, doneBy: null })
      .where("id", "=", itemId)
      .execute();
  });
}

export async function addDealForm(
  user: CurrentUser,
  dealId: string,
  input: { form: Exclude<ReraForm, "form_a">; formReference?: string; signedOn?: string; expiry?: string },
) {
  await requireDealWrite(user, dealId);
  await withActor(user, async (trx) => {
    const row = await trx
      .insertInto("dealForms")
      .values({ dealId, form: input.form, formReference: input.formReference ?? null, signedOn: input.signedOn ?? null, expiry: input.expiry ?? null })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "deal_form", row.id, { new: { dealId, ...input } });
  });
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export type PaymentInput = {
  kind: PaymentKind;
  payerContactId?: string;
  payee?: string;
  amountDue: number;
  amountPaid?: number;
  dueDate?: string;
  paidDate?: string;
  method?: PaymentMethod;
  chequeNumber?: string;
  bank?: string;
  heldByCompany?: boolean;
};

function paymentStatus(due: number, paid: number, dueDate: string | null | undefined) {
  if (paid > 0 && paid >= due) return "paid" as const;
  if (paid > 0) return "partially_paid" as const;
  return dueDate && dueDate <= todayInDubai() ? ("due" as const) : ("scheduled" as const);
}

export async function addPayment(user: CurrentUser, dealId: string, input: PaymentInput) {
  const deal = await requireDealWrite(user, dealId, "recordPayments");
  if (deal.dealType === "offplan" && input.heldByCompany && ["booking_payment", "installment"].includes(input.kind)) {
    throw new DomainError("offplan_money_to_escrow");
  }
  await withActor(user, async (trx) => {
    const paid = input.amountPaid ?? 0;
    const row = await trx
      .insertInto("dealPayments")
      .values({
        dealId,
        kind: input.kind,
        payerContactId: input.payerContactId ?? null,
        payee: input.payee ?? null,
        amountDue: String(input.amountDue),
        amountPaid: String(paid),
        dueDate: input.dueDate ?? null,
        paidDate: paid > 0 ? (input.paidDate ?? todayInDubai()) : null,
        method: input.method ?? null,
        chequeNumber: input.chequeNumber ?? null,
        bank: input.bank ?? null,
        heldByCompany: input.heldByCompany ?? false,
        status: paymentStatus(input.amountDue, paid, input.dueDate),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "deal_payment", row.id, { new: { dealId, ...input } });
    await refreshCommissionEligibility(trx, dealId);
  });
}

export async function recordPayment(
  user: CurrentUser,
  paymentId: string,
  input: { amountPaid: number; paidDate?: string; method?: PaymentMethod; chequeNumber?: string; bank?: string; bounced?: boolean },
) {
  const payment = await getDb().selectFrom("dealPayments").selectAll().where("id", "=", paymentId).executeTakeFirst();
  if (!payment) throw new DomainError("not_found");
  await requireDealWrite(user, payment.dealId, "recordPayments");
  await withActor(user, async (trx) => {
    const status = input.bounced ? ("bounced" as const) : paymentStatus(Number(payment.amountDue), input.amountPaid, payment.dueDate);
    const values = {
      amountPaid: String(input.bounced ? 0 : input.amountPaid),
      paidDate: input.bounced ? null : (input.paidDate ?? todayInDubai()),
      method: input.method ?? payment.method,
      chequeNumber: input.chequeNumber ?? payment.chequeNumber,
      bank: input.bank ?? payment.bank,
      status,
    };
    await trx.updateTable("dealPayments").set(values).where("id", "=", paymentId).execute();
    await audit(trx, user, "update", "deal_payment", paymentId, {
      old: { amountPaid: payment.amountPaid, status: payment.status, method: payment.method },
      new: values,
    });
    await refreshCommissionEligibility(trx, payment.dealId);
  });
}

/** Creates the buyer's instalments from the deal's payment plan (off-plan). Only when none exist yet. */
export async function generateSchedule(user: CurrentUser, dealId: string) {
  const deal = await requireDealWrite(user, dealId, "recordPayments");
  if (deal.dealType !== "offplan" || !deal.paymentPlanId || !deal.agreedPrice || !deal.projectUnitId) throw new DomainError("invalid_input");
  const db = getDb();
  const existing = await db.selectFrom("dealPayments").select("id").where("dealId", "=", dealId).where("kind", "in", ["booking_payment", "installment"]).executeTakeFirst();
  if (existing) throw new DomainError("duplicate");
  const [milestones, project, buyer] = await Promise.all([
    db.selectFrom("paymentPlanMilestones").selectAll().where("paymentPlanId", "=", deal.paymentPlanId).orderBy("seq").execute(),
    db
      .selectFrom("projectUnits")
      .innerJoin("projects", "projects.id", "projectUnits.projectId")
      .select(["projects.expectedHandover"])
      .where("projectUnits.id", "=", deal.projectUnitId)
      .executeTakeFirstOrThrow(),
    db.selectFrom("dealParties").select("contactId").where("dealId", "=", dealId).where("role", "=", "buyer").executeTakeFirst(),
  ]);
  const booking = await db.selectFrom("dealStageHistory").select("changedAt").where("dealId", "=", dealId).where("toStage", "=", "booked").executeTakeFirst();
  const bookingDate = booking ? booking.changedAt.toISOString().slice(0, 10) : todayInDubai();
  const schedule = buildSchedule({ price: deal.agreedPrice, milestones, bookingDate, expectedHandover: project.expectedHandover });
  await withActor(user, async (trx) => {
    await trx
      .insertInto("dealPayments")
      .values(
        schedule.map((s) => ({
          dealId,
          kind: s.kind,
          milestoneId: s.milestoneId,
          payerContactId: buyer?.contactId ?? null,
          payee: "developer_escrow",
          amountDue: s.amountDue,
          dueDate: s.dueDate,
          status: paymentStatus(Number(s.amountDue), 0, s.dueDate),
        })),
      )
      .execute();
    await audit(trx, user, "insert", "deal_payment", dealId, { new: { generatedFromPlan: deal.paymentPlanId, count: schedule.length } });
  });
}

/**
 * Off-plan: once the buyer has paid the developer's threshold, expected commissions become eligible
 * and the deal moves on to "commission eligible" if it was waiting at SPA or Oqood.
 */
async function refreshCommissionEligibility(trx: Trx, dealId: string) {
  const deal = await trx
    .selectFrom("deals")
    .leftJoin("projectUnits", "projectUnits.id", "deals.projectUnitId")
    .select(["deals.dealType", "deals.agreedPrice", "projectUnits.projectId"])
    .where("deals.id", "=", dealId)
    .executeTakeFirstOrThrow();
  if (deal.dealType !== "offplan" || !deal.agreedPrice || !deal.projectId) return;
  const payments = await trx.selectFrom("dealPayments").select(["kind", "amountPaid", "status"]).where("dealId", "=", dealId).execute();
  const paid = paidPercent(deal.agreedPrice, payments);
  const terms = await commissionTermsFor(deal.projectId, todayInDubai());
  if (!terms || paid < Number(terms.eligibilityPct)) return;
  await trx
    .updateTable("commissions")
    .set({ status: "eligible", eligibleOn: todayInDubai() })
    .where("dealId", "=", dealId)
    .where("status", "=", "expected")
    .where("payer", "=", "developer")
    .execute();
}

export function dealPaidPercent(price: string | null, payments: { kind: PaymentKind; amountPaid: string; status: string }[]) {
  return price ? paidPercent(price, payments) : 0;
}

// ---------------------------------------------------------------------------
// Commissions
// ---------------------------------------------------------------------------

/** Suggested commission for a new record: secondary buyer side at the standard rate, off-plan from the developer. */
export async function suggestedCommission(deal: Pick<Deal, "dealType" | "projectId">) {
  const vatPct = await feeRuleOr("vat_rate_pct", 5);
  if (deal.dealType === "secondary") {
    return { payer: "buyer" as CommissionPayer, ratePct: await feeRuleOr("secondary_buyer_commission_pct", 2), vatPct };
  }
  const terms = deal.projectId ? await commissionTermsFor(deal.projectId, todayInDubai()) : null;
  return { payer: "developer" as CommissionPayer, ratePct: terms ? Number(terms.commissionPct) : 0, vatPct, extra: terms ? Number(terms.extraIncentiveAmount) : 0 };
}

export type CommissionInput = { payer: CommissionPayer; payerContactId?: string; ratePct?: number; amount?: number; coBrokerSharePct?: number };

/**
 * Adds a commission to a deal. A commission below the default rate (or amount) is a discount: management adds it
 * directly; anyone else sends it for approval and it is created when approved.
 */
export async function addCommission(user: CurrentUser, dealId: string, input: CommissionInput): Promise<"applied" | "pending_approval"> {
  const deal = await requireDealWrite(user, dealId);
  const prepared = await prepareCommission(deal, input);
  const discount = await isDiscount(deal, input);
  return withActor(user, async (trx) => {
    if (discount && !decidesDirectly(user)) {
      const full = await getDeal(user, dealId);
      await requestApproval(trx, user, {
        kind: "commission_discount",
        entityType: "deal",
        entityId: dealId,
        payload: {
          summary: `${deal.reference} · ${full?.subject ?? ""}`.trim(),
          link: `/deals/${dealId}`,
          teamId: deal.teamId,
          input,
          defaultRatePct: discount.defaultRatePct,
          proposedAmount: prepared.base.amount,
          defaultAmount: discount.defaultAmount,
        },
      });
      return "pending_approval";
    }
    await insertCommission(trx, user, dealId, input, prepared, null);
    return "applied";
  });
}

/** Approved discount: create the commission as requested. */
export async function applyCommissionDiscount(ctx: ApprovalContext) {
  const deal = await ctx.trx.selectFrom("deals").selectAll().where("id", "=", ctx.entityId).executeTakeFirst();
  if (!deal) throw new DomainError("not_found");
  const input = ctx.payload.input as CommissionInput;
  const prepared = await prepareCommission(deal, input);
  await insertCommission(ctx.trx, ctx.decider, deal.id, input, prepared, ctx.approvalId);
}

/** Returns the default terms if `input` is below them, else null. Co-broker invoices are not discounts. */
async function isDiscount(deal: DealRow, input: CommissionInput) {
  if (input.payer === "co_broker") return null;
  const unit = deal.projectUnitId
    ? await getDb().selectFrom("projectUnits").select("projectId").where("id", "=", deal.projectUnitId).executeTakeFirst()
    : undefined;
  const defaults = await suggestedCommission({ dealType: deal.dealType, projectId: unit?.projectId ?? null });
  if (!defaults.ratePct) return null;
  if (input.amount === undefined) {
    return (input.ratePct ?? 0) < defaults.ratePct - 1e-9 ? { defaultRatePct: defaults.ratePct, defaultAmount: null } : null;
  }
  if (!deal.agreedPrice) return null;
  const defaultAmount = commissionAmounts(deal.agreedPrice, defaults.ratePct, defaults.vatPct).amount;
  return toFils(input.amount) < toFils(Number(defaultAmount)) ? { defaultRatePct: defaults.ratePct, defaultAmount } : null;
}

type DealRow = Selectable<Deals>;

async function prepareCommission(deal: DealRow, input: CommissionInput) {
  const dealId = deal.id;
  if (!deal.agreedPrice && input.amount === undefined) throw new DomainError("invalid_input", "price");
  const vatPct = await feeRuleOr("vat_rate_pct", 5);
  const base =
    input.amount !== undefined
      ? { amount: fromFils(toFils(input.amount)), vat: fromFils(Math.round((toFils(input.amount) * vatPct) / 100)) }
      : commissionAmounts(deal.agreedPrice!, input.ratePct ?? 0, vatPct);

  let payerDeveloperId: string | null = null;
  let payerCoBrokerId: string | null = null;
  let payerContactId: string | null = null;
  if (input.payer === "developer") {
    const dev = await getDb()
      .selectFrom("projectUnits")
      .innerJoin("projects", "projects.id", "projectUnits.projectId")
      .select("projects.developerId")
      .where("projectUnits.id", "=", deal.projectUnitId)
      .executeTakeFirst();
    if (!dev) throw new DomainError("invalid_input", "developer");
    payerDeveloperId = dev.developerId;
  } else if (input.payer === "co_broker") {
    if (!deal.coBrokerAgencyId) throw new DomainError("invalid_input", "co_broker");
    payerCoBrokerId = deal.coBrokerAgencyId;
  } else {
    payerContactId =
      input.payerContactId ??
      (await getDb().selectFrom("dealParties").select("contactId").where("dealId", "=", dealId).where("role", "=", input.payer).executeTakeFirst())?.contactId ??
      null;
    if (!payerContactId) throw new DomainError("buyer_required");
  }

  const agents = await dealAgents(dealId);
  const primary = agents.find((a) => a.isPrimary);
  const lines = defaultSplits({
    agentUserIds: agents.map((a) => a.userId),
    agentSharePct: Number(primary?.agentSharePct ?? 50),
    coBroker: deal.coBrokerAgencyId && input.payer !== "co_broker" ? { id: deal.coBrokerAgencyId, sharePct: input.coBrokerSharePct ?? 50 } : null,
  });
  return { base, payerContactId, payerDeveloperId, payerCoBrokerId, lines };
}

async function insertCommission(
  trx: Trx,
  user: CurrentUser,
  dealId: string,
  input: CommissionInput,
  p: Awaited<ReturnType<typeof prepareCommission>>,
  discountApprovalId: string | null,
) {
  const commission = await trx
    .insertInto("commissions")
    .values({
      dealId,
      payer: input.payer,
      payerContactId: p.payerContactId,
      payerDeveloperId: p.payerDeveloperId,
      payerCoBrokerId: p.payerCoBrokerId,
      ratePct: input.amount !== undefined ? null : String(input.ratePct ?? 0),
      amount: p.base.amount,
      vatAmount: p.base.vat,
      discountApprovalId,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await insertSplits(trx, commission.id, p.base.amount, p.lines);
  await audit(trx, user, "insert", "commission", commission.id, { new: { dealId, ...input, ...p.base, splits: p.lines, discountApprovalId } });
  await refreshCommissionEligibility(trx, dealId);
}

async function insertSplits(trx: Trx, commissionId: string, amount: string, lines: SplitLineInput[]) {
  const amounts = splitAmounts(amount, lines);
  await trx
    .insertInto("commissionSplits")
    .values(
      lines.map((l, i) => ({
        commissionId,
        beneficiary: l.beneficiary,
        userId: l.userId ?? null,
        coBrokerId: l.coBrokerId ?? null,
        sharePct: String(l.sharePct),
        amount: amounts[i],
      })),
    )
    .execute();
}

export type SplitLineInput = { beneficiary: SplitBeneficiary; userId?: string | null; coBrokerId?: string | null; sharePct: number };

/**
 * Changes a commission's split, before any of it is in a payout batch. Management changes it directly;
 * agents on the deal and sales managers send the change for approval.
 */
export async function replaceSplits(user: CurrentUser, commissionId: string, lines: SplitLineInput[]): Promise<"applied" | "pending_approval"> {
  const commission = await getDb().selectFrom("commissions").select(["id", "amount", "dealId", "status"]).where("id", "=", commissionId).executeTakeFirst();
  if (!commission) throw new DomainError("not_found");
  if (commission.status === "written_off") throw new DomainError("forbidden");
  const deal = decidesDirectly(user) ? null : await requireDealWrite(user, commission.dealId);
  const cleaned = lines.filter((l) => l.sharePct > 0);
  assertSplitsTotal100(cleaned);
  return withActor(user, async (trx) => {
    await assertSplitsChangeable(trx, commissionId);
    if (deal) {
      const userIds = cleaned.map((l) => l.userId).filter((v): v is string => !!v);
      const brokerIds = cleaned.map((l) => l.coBrokerId).filter((v): v is string => !!v);
      const users = userIds.length ? await trx.selectFrom("users").select(["id", "fullName"]).where("id", "in", userIds).execute() : [];
      const brokers = brokerIds.length ? await trx.selectFrom("coBrokerAgencies").select(["id", "name"]).where("id", "in", brokerIds).execute() : [];
      const labelled = cleaned.map((l) => ({
        ...l,
        label: users.find((u) => u.id === l.userId)?.fullName ?? brokers.find((b) => b.id === l.coBrokerId)?.name ?? undefined,
      }));
      await requestApproval(trx, user, {
        kind: "split_change",
        entityType: "commission",
        entityId: commissionId,
        payload: { summary: `${deal.reference} · ${formatAedPlain(commission.amount)}`, link: `/deals/${deal.id}`, teamId: deal.teamId, lines: labelled },
      });
      return "pending_approval";
    }
    await writeSplits(trx, user, commissionId, commission.amount, cleaned);
    return "applied";
  });
}

/** Approved split change. */
export async function applySplitChange(ctx: ApprovalContext) {
  const commission = await ctx.trx.selectFrom("commissions").select(["id", "amount"]).where("id", "=", ctx.entityId).executeTakeFirst();
  if (!commission) throw new DomainError("not_found");
  await assertSplitsChangeable(ctx.trx, commission.id);
  await writeSplits(ctx.trx, ctx.decider, commission.id, commission.amount, ctx.payload.lines as SplitLineInput[]);
}

async function assertSplitsChangeable(trx: Trx, commissionId: string) {
  const locked = await trx
    .selectFrom("commissionSplits")
    .select("id")
    .where("commissionId", "=", commissionId)
    .where((eb) => eb.or([eb("payoutBatchId", "is not", null), eb("payoutStatus", "in", ["approved", "paid"])]))
    .executeTakeFirst();
  if (locked) throw new DomainError("splits_in_payout");
}

async function writeSplits(trx: Trx, user: CurrentUser, commissionId: string, amount: string, lines: SplitLineInput[]) {
  const old = await trx.selectFrom("commissionSplits").selectAll().where("commissionId", "=", commissionId).execute();
  const payable = old.some((s) => s.payoutStatus === "payable");
  await trx.deleteFrom("commissionSplits").where("commissionId", "=", commissionId).execute();
  await insertSplits(trx, commissionId, amount, lines);
  if (payable) {
    await trx.updateTable("commissionSplits").set({ payoutStatus: "payable" }).where("commissionId", "=", commissionId).execute();
  }
  await audit(trx, user, "update", "commission_split", commissionId, { old, new: lines });
}

function formatAedPlain(amount: string) {
  return `AED ${Number(amount).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export async function markCommissionReceived(user: CurrentUser, commissionId: string, input: { receivedAmount: number; receivedOn: string }) {
  if (!can(user, "manageCommissions")) throw new DomainError("forbidden");
  const commission = await getDb().selectFrom("commissions").selectAll().where("id", "=", commissionId).executeTakeFirst();
  if (!commission) throw new DomainError("not_found");
  const total = Number(commission.amount) + Number(commission.vatAmount);
  const full = input.receivedAmount >= total - 0.005;
  await withActor(user, async (trx) => {
    await trx
      .updateTable("commissions")
      .set({ receivedAmount: String(input.receivedAmount), receivedOn: input.receivedOn, status: full ? "received" : commission.status })
      .where("id", "=", commissionId)
      .execute();
    if (full) {
      // Agents are paid once the money is in.
      await trx.updateTable("commissionSplits").set({ payoutStatus: "payable" }).where("commissionId", "=", commissionId).where("payoutStatus", "=", "not_payable").execute();
    }
    await audit(trx, user, "update", "commission", commissionId, {
      old: { receivedAmount: commission.receivedAmount, status: commission.status },
      new: { ...input, status: full ? "received" : commission.status },
    });
  });
}

export async function setCommissionStatus(user: CurrentUser, commissionId: string, status: "eligible" | "invoiced" | "written_off") {
  if (!can(user, "manageCommissions")) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    const old = await trx.selectFrom("commissions").select(["status"]).where("id", "=", commissionId).executeTakeFirst();
    if (!old) throw new DomainError("not_found");
    await trx
      .updateTable("commissions")
      .set({ status, ...(status === "eligible" ? { eligibleOn: todayInDubai() } : {}) })
      .where("id", "=", commissionId)
      .execute();
    if (status === "written_off") {
      await trx.updateTable("commissionSplits").set({ payoutStatus: "cancelled" }).where("commissionId", "=", commissionId).execute();
    }
    await audit(trx, user, "update", "commission", commissionId, { old, new: { status } });
  });
}
