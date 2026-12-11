import type { DealStage, DealType } from "../db-types";

export const STAGE_FLOW: Record<DealType, DealStage[]> = {
  secondary: [
    "viewing",
    "offer_accepted",
    "form_b_signed",
    "mou_signed",
    "mortgage_valuation",
    "noc_obtained",
    "mortgage_clearance",
    "transfer_scheduled",
    "transferred",
    "closed",
  ],
  offplan: [
    "eoi",
    "unit_reserved",
    "booked",
    "spa_signed",
    "oqood_registered",
    "commission_eligible",
    "commission_invoiced",
    "closed",
  ],
};

export const EXIT_STAGE: Record<DealType, DealStage> = {
  secondary: "fallen_through",
  offplan: "cancelled",
};

export const TERMINAL_STAGES: DealStage[] = ["closed", "fallen_through", "cancelled"];

/** Stages the database refuses unless every buyer and seller has approved KYC (see enforce_deal_stage_gates). */
export const KYC_GATED_STAGES: DealStage[] = [
  "form_b_signed",
  "mou_signed",
  "mortgage_valuation",
  "noc_obtained",
  "mortgage_clearance",
  "transfer_scheduled",
  "transferred",
  "booked",
  "spa_signed",
  "oqood_registered",
  "commission_eligible",
  "commission_invoiced",
  "closed",
];

export function isTerminal(stage: DealStage): boolean {
  return TERMINAL_STAGES.includes(stage);
}

export function firstStage(type: DealType): DealStage {
  return STAGE_FLOW[type][0];
}

/**
 * Stages a deal may move to: any later stage (optional steps such as mortgage can be skipped),
 * one step back (to correct a mistake), or the exit stage. Terminal deals don't move.
 */
export function allowedNextStages(type: DealType, current: DealStage): DealStage[] {
  if (isTerminal(current)) return [];
  const flow = STAGE_FLOW[type];
  const index = flow.indexOf(current);
  if (index === -1) return [];
  const next = flow.slice(index + 1);
  const back = index > 0 ? [flow[index - 1]] : [];
  return [...next, ...back, EXIT_STAGE[type]];
}

export function canMove(type: DealType, from: DealStage, to: DealStage): boolean {
  return allowedNextStages(type, from).includes(to);
}

/** Checklist item keys created for every new deal, by stage. Labels live in messages.deals.checklistItems. */
export const CHECKLIST_TEMPLATE: Record<DealType, Partial<Record<DealStage, string[]>>> = {
  secondary: {
    offer_accepted: ["buyer_kyc", "seller_kyc", "title_deed_copy"],
    form_b_signed: ["form_b"],
    mou_signed: ["form_f_signed", "deposit_cheque"],
    mortgage_valuation: ["mortgage_preapproval", "valuation_done"],
    noc_obtained: ["noc_applied", "noc_received"],
    mortgage_clearance: ["liability_letter", "clearance_cheque"],
    transfer_scheduled: ["trustee_appointment", "managers_cheques", "dld_fees_ready"],
    transferred: ["new_title_deed", "keys_handed"],
  },
  offplan: {
    eoi: ["eoi_paid"],
    unit_reserved: ["unit_hold_confirmed", "buyer_kyc"],
    booked: ["booking_form_signed", "booking_payment_paid", "dld_fee_paid"],
    spa_signed: ["spa_signed_buyer", "spa_signed_developer"],
    oqood_registered: ["oqood_certificate"],
    commission_eligible: ["threshold_confirmed"],
    commission_invoiced: ["invoice_sent"],
  },
};

export function checklistFor(type: DealType): { stage: DealStage; label: string }[] {
  const template = CHECKLIST_TEMPLATE[type];
  return STAGE_FLOW[type].flatMap((stage) => (template[stage] ?? []).map((label) => ({ stage, label })));
}
