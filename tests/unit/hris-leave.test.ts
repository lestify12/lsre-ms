import { describe, expect, it } from "vitest";
import { balances, entitlement, leaveDays, type LeaveType } from "@/lib/hris/leave";

const TYPES: LeaveType[] = [
  { code: "ANNUAL", name: "Annual Leave", paid: true, days: "15", minYears: "1", notOnProbation: false, pool: "annual", color: "#000" },
  { code: "BIENNIAL", name: "Biennial Leave", paid: true, days: "30", minYears: "2", notOnProbation: false, pool: "annual", color: "#000" },
  { code: "SICK", name: "Sick Leave", paid: true, days: "15", minYears: "0", notOnProbation: true, pool: null, color: "#000" },
  { code: "UNPAID", name: "Unpaid Leave", paid: false, days: "0", minYears: "0", notOnProbation: false, pool: null, color: "#000" },
];
const ON = new Date("2026-12-30T00:00:00Z");
const by = (code: string, list: ReturnType<typeof balances>) => list.find((b) => b.code === code)!;

describe("HRIS leave rules", () => {
  it("counts Monday to Saturday, leaving out Sundays and holidays", () => {
    // 2026-12-27 is a Sunday.
    expect(leaveDays("2026-12-27", "2026-12-27")).toBe(0);
    expect(leaveDays("2026-12-28", "2027-01-03")).toBe(6);
    expect(leaveDays("2026-12-28", "2027-01-03", ["2027-01-01"])).toBe(5);
    expect(leaveDays("2026-12-30", "2026-12-29")).toBe(0);
  });

  it("gives Annual after a year, Biennial after two, Sick after probation", () => {
    const t = (code: string) => TYPES.find((x) => x.code === code)!;
    expect(entitlement(t("ANNUAL"), "2026-03-01", ON)).toBe(0);
    expect(entitlement(t("ANNUAL"), "2025-12-01", ON)).toBe(15);
    expect(entitlement(t("BIENNIAL"), "2025-12-01", ON)).toBe(0);
    expect(entitlement(t("BIENNIAL"), "2024-11-01", ON)).toBe(30);
    expect(entitlement(t("SICK"), "2026-09-01", ON)).toBe(0);
    expect(entitlement(t("SICK"), "2026-03-01", ON)).toBe(15);
    expect(entitlement(t("SICK"), null, ON)).toBe(0);
  });

  it("shares one allowance between Annual and Biennial, and counts waiting days", () => {
    const b = balances(TYPES, "2024-01-01", { ANNUAL: 5 }, { BIENNIAL: 10 }, ON);
    // 30 days across both: 5 taken + 10 waiting leaves 15.
    expect(by("BIENNIAL", b).available).toBe(15);
    expect(by("ANNUAL", b).available).toBe(10);
    expect(by("SICK", b).available).toBe(15);
    expect(by("UNPAID", b).available).toBeNull();
    const none = balances(TYPES, "2026-10-01", {}, {}, ON);
    expect(by("ANNUAL", none).available).toBe(0);
    expect(by("SICK", none).available).toBe(0);
    const over = balances(TYPES, "2025-06-01", { ANNUAL: 20 }, {}, ON);
    expect(by("ANNUAL", over).available).toBe(0);
  });
});
