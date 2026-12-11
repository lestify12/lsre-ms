import { describe, expect, it } from "vitest";
import { allocate, toFils } from "@/lib/domain/money";
import { assertSplitsTotal100, commissionAmounts, defaultSplits, splitAmounts } from "@/lib/domain/commission";
import { DomainError } from "@/lib/errors";

describe("allocate", () => {
  it("splits exactly, giving rounding to the largest remainders", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1000, [50, 50])).toEqual([500, 500]);
    const parts = allocate(toFils("1234567.89"), [10, 50, 40]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(123456789);
  });
});

describe("commissionAmounts", () => {
  it("computes 2% plus 5% VAT on a secondary sale", () => {
    expect(commissionAmounts(2_500_000, 2, 5)).toEqual({ amount: "50000.00", vat: "2500.00" });
  });
  it("rounds to fils", () => {
    expect(commissionAmounts("1234567.89", 2.5, 5)).toEqual({ amount: "30864.20", vat: "1543.21" });
  });
});

describe("defaultSplits", () => {
  it("gives the agent their tier share and the company the rest", () => {
    const lines = defaultSplits({ agentUserIds: ["a"], agentSharePct: 50 });
    expect(lines).toEqual([
      { beneficiary: "agent", userId: "a", sharePct: 50 },
      { beneficiary: "company", sharePct: 50 },
    ]);
  });
  it("takes the co-broker share first and splits agents equally", () => {
    const lines = defaultSplits({
      agentUserIds: ["a", "b"],
      agentSharePct: 60,
      coBroker: { id: "cb", sharePct: 50 },
    });
    expect(lines).toEqual([
      { beneficiary: "co_broker", coBrokerId: "cb", sharePct: 50 },
      { beneficiary: "agent", userId: "a", sharePct: 15 },
      { beneficiary: "agent", userId: "b", sharePct: 15 },
      { beneficiary: "company", sharePct: 20 },
    ]);
    expect(() => assertSplitsTotal100(lines)).not.toThrow();
  });
  it("keeps the total at exactly 100 with awkward thirds", () => {
    const lines = defaultSplits({ agentUserIds: ["a", "b", "c"], agentSharePct: 50 });
    expect(lines.reduce((s, l) => s + l.sharePct, 0)).toBeCloseTo(100, 6);
    const amounts = splitAmounts("10000.01", lines);
    expect(amounts.reduce((s, a) => s + toFils(a), 0)).toBe(1000001);
  });
  it("rejects splits that don't total 100", () => {
    expect(() => assertSplitsTotal100([{ sharePct: 60 }, { sharePct: 30 }])).toThrow(DomainError);
  });
});
