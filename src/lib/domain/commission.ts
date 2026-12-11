import type { SplitBeneficiary } from "../db-types";
import { DomainError } from "../errors";
import { allocate, fromFils, toFils } from "./money";

/** Commission (excl. VAT) and VAT for a price and rate, rounded to fils. */
export function commissionAmounts(price: number | string, ratePct: number, vatPct: number) {
  const amountFils = Math.round((toFils(price) * ratePct) / 100);
  const vatFils = Math.round((amountFils * vatPct) / 100);
  return { amount: fromFils(amountFils), vat: fromFils(vatFils) };
}

export type SplitLine = {
  beneficiary: SplitBeneficiary;
  userId?: string | null;
  coBrokerId?: string | null;
  sharePct: number;
};

/**
 * Default split of one commission:
 * - a co-broker (Form I) takes its agreed share first;
 * - the deal agents share their tier % of what remains, equally;
 * - the company keeps the rest.
 * Percentages are rounded to 2 decimals; the company line absorbs rounding so the total is exactly 100.
 */
export function defaultSplits(input: {
  agentUserIds: string[];
  agentSharePct: number;
  coBroker?: { id: string; sharePct: number } | null;
}): SplitLine[] {
  const lines: SplitLine[] = [];
  let remaining = 100;
  if (input.coBroker) {
    lines.push({ beneficiary: "co_broker", coBrokerId: input.coBroker.id, sharePct: input.coBroker.sharePct });
    remaining -= input.coBroker.sharePct;
  }
  const agents = input.agentUserIds;
  if (agents.length > 0) {
    const each = Math.floor(((remaining * input.agentSharePct) / 100 / agents.length) * 100) / 100;
    for (const userId of agents) lines.push({ beneficiary: "agent", userId, sharePct: each });
  }
  const used = lines.reduce((sum, l) => sum + l.sharePct, 0);
  lines.push({ beneficiary: "company", sharePct: Math.round((100 - used) * 100) / 100 });
  return lines;
}

export function assertSplitsTotal100(lines: { sharePct: number }[]) {
  const total = lines.reduce((sum, l) => sum + l.sharePct, 0);
  if (Math.abs(total - 100) > 0.001) throw new DomainError("splits_must_total_100", total.toFixed(2));
}

/** Amount for each split line; the amounts add up exactly to `amount`. */
export function splitAmounts(amount: number | string, lines: { sharePct: number }[]): string[] {
  return allocate(toFils(amount), lines.map((l) => l.sharePct)).map(fromFils);
}
