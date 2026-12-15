import type { MilestoneTrigger, PaymentKind } from "../db-types";
import { DomainError } from "../errors";
import { addMonths } from "../format";
import { allocate, fromFils, toFils } from "./money";

export type PlanMilestone = {
  id: string;
  seq: number;
  label: string;
  percent: number | string;
  trigger: MilestoneTrigger;
  triggerDate: string | null;
  triggerMonths: number | null;
};

export type ScheduledPayment = {
  milestoneId: string;
  label: string;
  kind: PaymentKind;
  amountDue: string;
  /** null when the due date depends on construction progress or an unknown handover date */
  dueDate: string | null;
};

export function assertPlanTotals100(milestones: { percent: number | string }[]) {
  const total = milestones.reduce((sum, m) => sum + Number(m.percent), 0);
  if (Math.abs(total - 100) > 0.001) throw new DomainError("plan_must_total_100", total.toFixed(2));
}

function dueDateFor(m: PlanMilestone, bookingDate: string, handover: string | null): string | null {
  switch (m.trigger) {
    case "on_booking":
      return bookingDate;
    case "fixed_date":
      return m.triggerDate;
    case "months_after_booking":
      return addMonths(bookingDate, m.triggerMonths ?? 0);
    case "on_handover":
      return handover;
    case "months_after_handover":
      return handover ? addMonths(handover, m.triggerMonths ?? 0) : null;
    case "construction_percent":
      return null;
  }
}

/** Builds the buyer's instalment schedule for an off-plan unit. Amounts add up exactly to the price. */
export function buildSchedule(input: {
  price: number | string;
  milestones: PlanMilestone[];
  bookingDate: string;
  expectedHandover: string | null;
}): ScheduledPayment[] {
  const milestones = [...input.milestones].sort((a, b) => a.seq - b.seq);
  assertPlanTotals100(milestones);
  const amounts = allocate(
    toFils(input.price),
    milestones.map((m) => Number(m.percent)),
  );
  return milestones.map((m, i) => ({
    milestoneId: m.id,
    label: m.label,
    kind: i === 0 && m.trigger === "on_booking" ? "booking_payment" : "installment",
    amountDue: fromFils(amounts[i]),
    dueDate: dueDateFor(m, input.bookingDate, input.expectedHandover),
  }));
}

export const PRICE_PAYMENT_KINDS: PaymentKind[] = ["booking_payment", "installment", "balance_payment"];

/** Percentage of the price the buyer has paid (booking, instalments, balance), 2 decimals. */
export function paidPercent(
  price: number | string,
  payments: { kind: PaymentKind; amountPaid: number | string; status: string }[],
): number {
  const priceFils = toFils(price);
  if (priceFils <= 0) return 0;
  const paidFils = payments
    .filter((p) => PRICE_PAYMENT_KINDS.includes(p.kind) && !["bounced", "refunded", "cancelled"].includes(p.status))
    .reduce((sum, p) => sum + toFils(p.amountPaid), 0);
  return Math.floor((paidFils / priceFils) * 10000) / 100;
}
