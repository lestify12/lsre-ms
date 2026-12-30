import { hhmm, weekday, type Day } from "./attendance";

/**
 * Payroll rules (as in the old HRIS, with the fixes noted). Pure: the service gathers salaries, the month's days and
 * HR's extra lines and this works out the payslip.
 *
 * - Day rate = basic ÷ 26. Half a day is rounded to whole dirhams.
 * - Late fine (only on days counted late; agents by their 10:15 rule): in from 12:01 → half a day, from 10:31 →
 *   AED 100, otherwise AED 50.
 * - Leaving early (not agents; no time out → no fine): Mon–Fri from 19:00 none, 18:31 → 25, 17:46 → 50, 16:00 → 100,
 *   earlier → half a day. Saturday: 16:00 none, 15:31 → 25, 14:46 → 50, 13:00 → 100, earlier → half a day.
 * - Absent without leave (a past working day with no punch and no leave): a day's pay. New: the old HRIS didn't deduct.
 * - Unpaid leave days: a day's pay each (Sundays and holidays aren't counted).
 * - Joined during the month: salary and allowances for the days from the hire date. New: the old HRIS paid in full.
 */

export const PAY_DAYS = 26;

export type LineKey = "basic" | "housing" | "other" | "extra" | "late" | "early" | "absent" | "unpaid" | "advance" | "adjustment";
export type PayLine = { key: LineKey; label: string; detail?: string; amount: number };
export type Fine = { day: string; key: "late" | "early" | "absent" | "unpaid"; detail: string; amount: number };

export const round2 = (n: number) => Math.round(n * 100) / 100;
const t = (h: number, m: number) => h * 60 + m;

export function lateFine(timeIn: number, halfDay: number): number {
  if (timeIn >= t(12, 1)) return halfDay;
  if (timeIn >= t(10, 31)) return 100;
  return 50;
}

export function earlyFine(timeOut: number, saturday: boolean, halfDay: number): number {
  const [none, a, b, c] = saturday ? [t(16, 0), t(15, 31), t(14, 46), t(13, 0)] : [t(19, 0), t(18, 31), t(17, 46), t(16, 0)];
  if (timeOut >= none) return 0;
  if (timeOut >= a) return 25;
  if (timeOut >= b) return 50;
  if (timeOut >= c) return 100;
  return halfDay;
}

const WORKED = new Set(["present", "late", "no_time_out", "no_time_in", "in"]);

export type PayInput = {
  basic: number;
  housing: number;
  other: number;
  hireDate: string | null;
  /** First and last day of the month (YYYY-MM-DD). */
  from: string;
  to: string;
  days: Day[];
  adjustments: { kind: "earning" | "deduction"; label: string; amount: number }[];
  /** Cash-advance instalments due this month. */
  advances?: { label: string; amount: number }[];
};

export type Payslip = { earnings: PayLine[]; deductions: PayLine[]; gross: number; totalDeductions: number; net: number; dayRate: number; fines: Fine[] };

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function payslip(i: PayInput): Payslip {
  const dayRate = i.basic / PAY_DAYS;
  const halfDay = Math.round(dayRate / 2);
  const monthDays = Number(i.to.slice(8, 10));
  const joined = i.hireDate && i.hireDate > i.from && i.hireDate <= i.to ? i.hireDate : null;
  const share = joined ? (monthDays - Number(joined.slice(8, 10)) + 1) / monthDays : 1;
  const part = joined ? `From ${fmtDay(joined)} (${monthDays - Number(joined.slice(8, 10)) + 1} of ${monthDays} days)` : undefined;

  const earnings: PayLine[] = [{ key: "basic", label: "Basic salary", detail: part, amount: round2(i.basic * share) }];
  if (i.housing > 0) earnings.push({ key: "housing", label: "Housing allowance", detail: part, amount: round2(i.housing * share) });
  if (i.other > 0) earnings.push({ key: "other", label: "Other allowance", detail: part, amount: round2(i.other * share) });
  for (const a of i.adjustments.filter((x) => x.kind === "earning")) earnings.push({ key: "extra", label: a.label, amount: round2(a.amount) });

  const fines: Fine[] = [];
  for (const d of i.days) {
    if (d.status === "absent") fines.push({ day: d.day, key: "absent", detail: "Absent without leave", amount: round2(dayRate) });
    else if (d.status === "leave" && d.unpaid) fines.push({ day: d.day, key: "unpaid", detail: d.label ?? "Unpaid leave", amount: round2(dayRate) });
    if (!WORKED.has(d.status)) continue;
    if (d.lateMin > 0 && d.timeIn != null) fines.push({ day: d.day, key: "late", detail: `In at ${hhmm(d.timeIn)}`, amount: lateFine(d.timeIn, halfDay) });
    if (d.earlyMin > 0 && d.timeOut != null) {
      const f = earlyFine(d.timeOut, weekday(d.day) === 6, halfDay);
      if (f > 0) fines.push({ day: d.day, key: "early", detail: `Out at ${hhmm(d.timeOut)}`, amount: f });
    }
  }

  const deductions: PayLine[] = [];
  const group = (key: Fine["key"], label: string, unit: string) => {
    const list = fines.filter((f) => f.key === key);
    if (list.length) deductions.push({ key, label, detail: plural(list.length, unit), amount: round2(list.reduce((s, f) => s + f.amount, 0)) });
  };
  group("late", "Late arrival fines", "day");
  group("early", "Leaving early fines", "day");
  group("absent", "Absent without leave", "day");
  group("unpaid", "Unpaid leave", "day");
  for (const a of i.advances ?? []) deductions.push({ key: "advance", label: a.label, amount: round2(a.amount) });
  for (const a of i.adjustments.filter((x) => x.kind === "deduction")) deductions.push({ key: "adjustment", label: a.label, amount: round2(a.amount) });

  const gross = round2(earnings.reduce((s, l) => s + l.amount, 0));
  const totalDeductions = round2(deductions.reduce((s, l) => s + l.amount, 0));
  return { earnings, deductions, gross, totalDeductions, net: round2(Math.max(0, gross - totalDeductions)), dayRate: round2(dayRate), fines };
}

/** Basic, allowances and extra earnings from a payslip's lines, for the register. */
export function lineTotals(earnings: PayLine[]) {
  const sum = (keys: LineKey[]) => round2(earnings.filter((l) => keys.includes(l.key)).reduce((s, l) => s + l.amount, 0));
  return { basic: sum(["basic"]), allowances: sum(["housing", "other"]), extra: sum(["extra"]) };
}
