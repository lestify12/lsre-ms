import { describe, expect, it } from "vitest";
import { buildDay, type DayInput } from "@/lib/hris/attendance";
import { earlyFine, lateFine, lineTotals, payslip } from "@/lib/hris/payroll";

const t = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const base: DayInput = { day: "2026-11-02", today: "2026-12-30", nowMin: 600, dataStart: "2026-01-01", hireDate: "2025-01-01", tracked: true, agent: false, punches: [] };
const NOV = { from: "2026-11-01", to: "2026-11-30" };

describe("HRIS payroll rules", () => {
  it("fines lates and early leaving by the old tiers", () => {
    expect(lateFine(t("09:20"), 100)).toBe(50);
    expect(lateFine(t("10:31"), 100)).toBe(100);
    expect(lateFine(t("12:01"), 100)).toBe(100);
    expect(lateFine(t("12:01"), 192)).toBe(192);
    expect(earlyFine(t("19:00"), false, 192)).toBe(0);
    expect(earlyFine(t("18:40"), false, 192)).toBe(25);
    expect(earlyFine(t("18:00"), false, 192)).toBe(50);
    expect(earlyFine(t("16:30"), false, 192)).toBe(100);
    expect(earlyFine(t("15:00"), false, 192)).toBe(192);
    expect(earlyFine(t("15:40"), true, 192)).toBe(25);
    expect(earlyFine(t("12:00"), true, 192)).toBe(192);
  });

  it("builds a payslip from salary, days and extra lines", () => {
    const days = [
      buildDay({ ...base, punches: [t("09:40"), t("19:00")] }), // late 50
      buildDay({ ...base, day: "2026-11-03", punches: [t("09:00"), t("18:00")] }), // early 50
      buildDay({ ...base, day: "2026-11-04" }), // absent: a day
      buildDay({ ...base, day: "2026-11-05", leave: { typeName: "Unpaid Leave", unpaid: true } }),
      buildDay({ ...base, day: "2026-11-06", leave: { typeName: "Annual Leave", unpaid: false } }),
      buildDay({ ...base, day: "2026-11-07", punches: [t("09:00")] }), // no time out: no early fine
      buildDay({ ...base, day: "2026-11-08" }), // Sunday
    ];
    const s = payslip({
      basic: 5200,
      housing: 1000,
      other: 0,
      hireDate: "2025-01-01",
      ...NOV,
      days,
      adjustments: [
        { kind: "earning", label: "Commission", amount: 1500 },
        { kind: "deduction", label: "Phone bill", amount: 80 },
      ],
    });
    expect(s.dayRate).toBe(200);
    expect(s.earnings.map((l) => l.key)).toEqual(["basic", "housing", "extra"]);
    expect(s.gross).toBe(7700);
    expect(s.deductions).toEqual([
      expect.objectContaining({ key: "late", amount: 50, detail: "1 day" }),
      expect.objectContaining({ key: "early", amount: 50 }),
      expect.objectContaining({ key: "absent", amount: 200 }),
      expect.objectContaining({ key: "unpaid", amount: 200 }),
      expect.objectContaining({ key: "adjustment", label: "Phone bill", amount: 80 }),
    ]);
    expect(s.totalDeductions).toBe(580);
    expect(s.net).toBe(7120);
    expect(lineTotals(s.earnings)).toEqual({ basic: 5200, allowances: 1000, extra: 1500 });
  });

  it("pays joiners from their hire date, agents aren't fined for leaving, and net never goes below zero", () => {
    const joined = payslip({ basic: 3000, housing: 0, other: 0, hireDate: "2026-11-16", ...NOV, days: [], adjustments: [] });
    expect(joined.gross).toBe(1500);
    expect(joined.earnings[0].detail).toBe("From 16 Nov (15 of 30 days)");
    const agentDay = buildDay({ ...base, agent: true, punches: [t("10:00"), t("15:00")] });
    expect(payslip({ basic: 2600, housing: 0, other: 0, hireDate: null, ...NOV, days: [agentDay], adjustments: [] }).totalDeductions).toBe(0);
    const big = payslip({ basic: 1000, housing: 0, other: 0, hireDate: null, ...NOV, days: [], adjustments: [{ kind: "deduction", label: "Loss", amount: 5000 }] });
    expect(big.net).toBe(0);
  });
});
