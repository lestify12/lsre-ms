/**
 * Leave rules, as in the LUXE-HRIS:
 * - Days count Monday to Saturday, leaving out Sundays and public holidays.
 * - Annual (15 days) needs a year of service, Biennial (30) two years; the two share one allowance, so someone with two
 *   years has 30 days across both, not 45.
 * - Sick leave (15 days) can't be taken on probation (the first 6 months).
 * - Unpaid leave has no limit; it is taken off pay.
 * Pending requests count against what is left (the old HRIS let people ask for more than they had).
 */
import { onProbation, yearsOfService } from "./rules";

export type LeaveType = {
  code: string;
  name: string;
  paid: boolean;
  days: number | string;
  minYears: number | string;
  notOnProbation: boolean;
  pool: string | null;
  color: string;
};

export const LEAVE_STATUSES = ["pending", "approved", "unpaid", "rejected", "cancelled"] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  unpaid: "Unpaid",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Every date from start to end, inclusive (YYYY-MM-DD). */
export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || Number.isNaN(last.getTime())) return out;
  for (let i = 0; d <= last && i < 400; i++) {
    out.push(iso(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Working days in a range: Monday to Saturday, not holidays. */
export function leaveDays(start: string, end: string, holidays: Iterable<string> = []): number {
  const off = new Set(holidays);
  return datesBetween(start, end).filter((day) => new Date(`${day}T00:00:00Z`).getUTCDay() !== 0 && !off.has(day)).length;
}

/** What a person may take of each type this year. */
export function entitlement(type: LeaveType, hireDate: string | null, on: Date = new Date()): number {
  if (!type.paid) return 0;
  if (type.notOnProbation && (hireDate == null || onProbation(hireDate, on))) return 0;
  if (Number(type.minYears) > 0 && yearsOfService(hireDate, on) < Number(type.minYears)) return 0;
  return Number(type.days);
}

export type Balance = {
  code: string;
  name: string;
  color: string;
  paid: boolean;
  entitlement: number;
  used: number;
  pending: number;
  /** What can still be asked for (0 when none); null for unpaid leave, which has no limit. */
  available: number | null;
};

/**
 * Balances for one person and year. `taken` holds the days per type already approved (plus HR's opening figures)
 * and `pending` the days waiting for a decision.
 */
export function balances(
  types: LeaveType[],
  hireDate: string | null,
  taken: Record<string, number>,
  pending: Record<string, number>,
  on: Date = new Date(),
): Balance[] {
  const ent = Object.fromEntries(types.map((t) => [t.code, entitlement(t, hireDate, on)]));
  const pools = new Map<string, { max: number; spent: number }>();
  for (const t of types) {
    if (!t.pool || !t.paid) continue;
    const p = pools.get(t.pool) ?? { max: 0, spent: 0 };
    p.max = Math.max(p.max, ent[t.code]);
    p.spent += (taken[t.code] ?? 0) + (pending[t.code] ?? 0);
    pools.set(t.pool, p);
  }
  return types.map((t) => {
    const used = taken[t.code] ?? 0;
    const waiting = pending[t.code] ?? 0;
    let available: number | null = null;
    if (t.paid) {
      available = ent[t.code] - used - waiting;
      const pool = t.pool ? pools.get(t.pool) : undefined;
      if (pool) available = Math.min(available, pool.max - pool.spent);
      available = ent[t.code] > 0 ? Math.max(0, available) : 0;
    }
    return { code: t.code, name: t.name, color: t.color, paid: t.paid, entitlement: ent[t.code], used, pending: waiting, available };
  });
}
