import type { PaymentKind } from "../db-types";
import { toFils } from "./money";
import { PRICE_PAYMENT_KINDS } from "./payment-schedule";

export type ForecastPayment = { kind: PaymentKind; amountDue: string | number; amountPaid: string | number; dueDate: string | null; status: string };

const DEAD = ["bounced", "refunded", "cancelled"];
const OPEN = ["scheduled", "due", "partially_paid"];

/**
 * When an off-plan developer commission becomes due: the first day the buyer will have paid `eligibilityPct`
 * of the price if they pay the schedule on time. Returns `today` when the threshold is already met (or an
 * overdue instalment would meet it), or null when the schedule never reaches it.
 */
export function eligibilityDate(price: string | number, eligibilityPct: number, payments: ForecastPayment[], today: string): string | null {
  const threshold = Math.ceil((toFils(price) * eligibilityPct) / 100);
  const counted = payments.filter((p) => PRICE_PAYMENT_KINDS.includes(p.kind) && !DEAD.includes(p.status));
  let total = counted.reduce((sum, p) => sum + toFils(p.amountPaid), 0);
  if (total >= threshold) return today;
  const upcoming = counted
    .filter((p) => OPEN.includes(p.status) && p.dueDate)
    .sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : a.dueDate! > b.dueDate! ? 1 : 0));
  for (const p of upcoming) {
    total += Math.max(0, toFils(p.amountDue) - toFils(p.amountPaid));
    if (total >= threshold) return p.dueDate! < today ? today : p.dueDate!;
  }
  return null;
}

/** "YYYY-MM" for the `count` months ending with the month of `today`. */
export function lastMonths(today: string, count: number): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/** "YYYY-MM" for the `count` months starting with the month of `today`. */
export function nextMonths(today: string, count: number): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7));
}
