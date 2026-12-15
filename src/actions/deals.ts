"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import { isLocale } from "@/i18n/config";
import { DomainError } from "@/lib/errors";
import {
  addCommission,
  addDealAgent,
  addDealForm,
  addDealParty,
  addPayment,
  createDeal,
  generateSchedule,
  markCommissionReceived,
  moveDealStage,
  recordPayment,
  removeDealAgent,
  removeDealParty,
  replaceSplits,
  setCommissionStatus,
  toggleChecklistItem,
  updateDealTerms,
} from "@/lib/services/deals";
import { checkbox, date, id, money, oneOf, optDate, optId, optMoney, optOneOf, optPct, optText } from "@/lib/validation";

const finance = ["cash", "mortgage", "developer_plan"] as const;
const partyRoles = ["buyer", "seller", "buyer_representative", "seller_representative"] as const;
const stages = [
  "viewing", "offer_accepted", "form_b_signed", "mou_signed", "mortgage_valuation", "noc_obtained", "mortgage_clearance",
  "transfer_scheduled", "transferred", "eoi", "unit_reserved", "booked", "spa_signed", "oqood_registered",
  "commission_eligible", "commission_invoiced", "closed", "fallen_through", "cancelled",
] as const;
const paymentKinds = [
  "security_deposit", "eoi_deposit", "booking_payment", "installment", "dld_fee", "oqood_fee", "noc_fee",
  "trustee_fee", "mortgage_registration_fee", "balance_payment", "refund", "other",
] as const;
const methods = ["bank_transfer", "cheque", "managers_cheque", "card", "cash", "virtual_asset", "other"] as const;
const payers = ["buyer", "seller", "developer", "co_broker"] as const;

export const createDealAction = formAction(
  {
    permission: "manageDeals",
    schema: z
      .object({
        locale: optText(),
        type: oneOf(["secondary", "offplan"] as const),
        leadId: optId(),
        listingId: optId(),
        projectUnitId: optId(),
        paymentPlanId: optId(),
        buyerContactId: optId(),
        agreedPrice: optMoney(),
        finance: optOneOf(finance),
        mortgageBank: optText(),
        expectedCloseDate: optDate(),
        primaryAgentId: optId(),
        coBrokerName: optText(),
        coBrokerOrn: optText(),
        coBrokerAgentBrn: optText(),
        coBrokerSide: optOneOf(["buyer", "seller"] as const),
      })
      .refine((v) => v.type !== "secondary" || v.listingId, { path: ["listingId"], error: "required" })
      .refine((v) => v.type !== "offplan" || v.projectUnitId, { path: ["projectUnitId"], error: "required" })
      .refine((v) => !v.coBrokerName || v.coBrokerSide, { path: ["coBrokerSide"], error: "required" }),
  },
  async ({ locale, coBrokerName, coBrokerOrn, coBrokerAgentBrn, coBrokerSide, ...input }, user) => {
    const dealId = await createDeal(user, {
      ...input,
      coBroker: coBrokerName ? { name: coBrokerName, orn: coBrokerOrn, agentBrn: coBrokerAgentBrn, side: coBrokerSide! } : undefined,
    });
    redirect(`/${isLocale(locale) ? locale : "en"}/deals/${dealId}`);
  },
);

export const updateDealTermsAction = formAction(
  {
    permission: "manageDeals",
    schema: z.object({
      dealId: id(),
      agreedPrice: optMoney(),
      finance: optOneOf(finance),
      mortgageBank: optText(),
      expectedCloseDate: optDate(),
      paymentPlanId: optId(),
    }),
  },
  async ({ dealId, ...input }, user) => {
    await updateDealTerms(user, dealId, input);
  },
);

export const moveDealStageAction = formAction(
  { permission: "manageDeals", schema: z.object({ dealId: id(), stage: oneOf(stages), exitReason: optText(), note: optText() }) },
  async (input, user) => {
    await moveDealStage(user, input.dealId, input.stage, input);
  },
);

export const addDealPartyAction = formAction(
  { permission: "manageDeals", schema: z.object({ dealId: id(), contactId: id(), role: oneOf(partyRoles), sharePct: optPct() }) },
  async (input, user) => {
    await addDealParty(user, input.dealId, input.contactId, input.role, input.sharePct);
  },
);

export const removeDealPartyAction = formAction(
  { permission: "manageDeals", schema: z.object({ dealId: id(), contactId: id(), role: oneOf(partyRoles) }) },
  async (input, user) => {
    await removeDealParty(user, input.dealId, input.contactId, input.role);
  },
);

export const addDealAgentAction = formAction(
  { permission: "manageDeals", schema: z.object({ dealId: id(), userId: id() }) },
  async (input, user) => {
    await addDealAgent(user, input.dealId, input.userId);
  },
);

export const removeDealAgentAction = formAction(
  { permission: "manageDeals", schema: z.object({ dealId: id(), userId: id() }) },
  async (input, user) => {
    await removeDealAgent(user, input.dealId, input.userId);
  },
);

export const toggleChecklistAction = formAction(
  { permission: "manageDeals", schema: z.object({ itemId: id(), done: checkbox() }) },
  async (input, user) => {
    await toggleChecklistItem(user, input.itemId, input.done);
  },
);

export const addDealFormAction = formAction(
  {
    permission: "manageDeals",
    schema: z.object({ dealId: id(), form: oneOf(["form_b", "form_f", "form_i"] as const), formReference: optText(), signedOn: optDate(), expiry: optDate() }),
  },
  async ({ dealId, ...input }, user) => {
    await addDealForm(user, dealId, input);
  },
);

export const addPaymentAction = formAction(
  {
    permission: "recordPayments",
    schema: z.object({
      dealId: id(),
      kind: oneOf(paymentKinds),
      payerContactId: optId(),
      payee: optText(),
      amountDue: money(),
      amountPaid: optMoney(),
      dueDate: optDate(),
      paidDate: optDate(),
      method: optOneOf(methods),
      chequeNumber: optText(),
      bank: optText(),
      heldByCompany: checkbox(),
    }),
  },
  async ({ dealId, ...input }, user) => {
    await addPayment(user, dealId, input);
  },
);

export const recordPaymentAction = formAction(
  {
    permission: "recordPayments",
    schema: z.object({
      paymentId: id(),
      amountPaid: money(),
      paidDate: optDate(),
      method: optOneOf(methods),
      chequeNumber: optText(),
      bank: optText(),
      bounced: checkbox(),
    }),
  },
  async ({ paymentId, ...input }, user) => {
    await recordPayment(user, paymentId, input);
  },
);

export const generateScheduleAction = formAction(
  { permission: "recordPayments", schema: z.object({ dealId: id() }) },
  async (input, user) => {
    await generateSchedule(user, input.dealId);
  },
);

export const addCommissionAction = formAction(
  {
    permission: "manageDeals",
    schema: z
      .object({
        dealId: id(),
        payer: oneOf(payers),
        payerContactId: optId(),
        ratePct: optPct(),
        amount: optMoney(),
        coBrokerSharePct: optPct(),
      })
      .refine((v) => v.ratePct !== undefined || v.amount !== undefined, { path: ["ratePct"], error: "required" }),
  },
  async ({ dealId, ...input }, user) => {
    const outcome = await addCommission(user, dealId, input);
    return { status: "success", notice: outcome === "pending_approval" ? "pending_approval" : undefined };
  },
);

const asArray = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

/** Split rows come as parallel arrays: beneficiary key ("company", "user:<id>", "co_broker:<id>") and share %. */
export const replaceSplitsAction = formAction(
  {
    permission: "manageDeals",
    schema: z.object({
      commissionId: id(),
      who: z.preprocess(asArray, z.array(z.string())),
      kind: z.preprocess(asArray, z.array(z.string())),
      share: z.preprocess(asArray, z.array(z.string())),
    }),
  },
  async (input, user) => {
    const beneficiaries = ["company", "agent", "listing_agent", "lead_source", "manager", "co_broker", "referrer"] as const;
    const lines = input.who.map((who, i) => {
      const share = Number((input.share[i] ?? "").replace(/,/g, "") || 0);
      const beneficiary = z.enum(beneficiaries).safeParse(input.kind[i]);
      if (!beneficiary.success || !Number.isFinite(share)) throw new DomainError("invalid_input");
      const [type, ref] = who.split(":");
      return {
        beneficiary: beneficiary.data,
        userId: type === "user" ? ref : null,
        coBrokerId: type === "co_broker" ? ref : null,
        sharePct: share,
      };
    });
    const outcome = await replaceSplits(user, input.commissionId, lines);
    return { status: "success", notice: outcome === "pending_approval" ? "pending_approval" : undefined };
  },
);

export const commissionReceivedAction = formAction(
  { permission: "manageCommissions", schema: z.object({ commissionId: id(), receivedAmount: money(), receivedOn: date() }) },
  async ({ commissionId, ...input }, user) => {
    await markCommissionReceived(user, commissionId, input);
  },
);

export const commissionStatusAction = formAction(
  { permission: "manageCommissions", schema: z.object({ commissionId: id(), status: oneOf(["eligible", "invoiced", "written_off"] as const) }) },
  async (input, user) => {
    await setCommissionStatus(user, input.commissionId, input.status);
  },
);

