import { describe, expect, it } from "vitest";
import { buildSchedule, paidPercent, type PlanMilestone } from "@/lib/domain/payment-schedule";
import { DomainError } from "@/lib/errors";

const m = (seq: number, percent: number, trigger: PlanMilestone["trigger"], extra: Partial<PlanMilestone> = {}): PlanMilestone => ({
  id: `m${seq}`,
  seq,
  label: `M${seq}`,
  percent,
  trigger,
  triggerDate: null,
  triggerMonths: null,
  ...extra,
});

describe("buildSchedule", () => {
  it("builds a 60/40 plan with exact amounts and due dates", () => {
    const schedule = buildSchedule({
      price: "1500000",
      bookingDate: "2027-01-31",
      expectedHandover: "2029-06-30",
      milestones: [
        m(1, 10, "on_booking"),
        m(2, 10, "months_after_booking", { triggerMonths: 1 }),
        m(3, 40, "construction_percent"),
        m(4, 40, "on_handover"),
      ],
    });
    expect(schedule.map((s) => [s.kind, s.amountDue, s.dueDate])).toEqual([
      ["booking_payment", "150000.00", "2027-01-31"],
      ["installment", "150000.00", "2027-02-28"],
      ["installment", "600000.00", null],
      ["installment", "600000.00", "2029-06-30"],
    ]);
  });

  it("puts rounding fils on a milestone so the total equals the price", () => {
    const schedule = buildSchedule({
      price: "1000000.01",
      bookingDate: "2027-01-01",
      expectedHandover: null,
      milestones: [m(1, 33.33, "on_booking"), m(2, 33.33, "fixed_date", { triggerDate: "2027-06-01" }), m(3, 33.34, "months_after_handover", { triggerMonths: 12 })],
    });
    const total = schedule.reduce((sum, s) => sum + Math.round(Number(s.amountDue) * 100), 0);
    expect(total).toBe(100000001);
    expect(schedule[2].dueDate).toBeNull();
  });

  it("refuses plans that don't total 100%", () => {
    expect(() =>
      buildSchedule({ price: 1, bookingDate: "2027-01-01", expectedHandover: null, milestones: [m(1, 90, "on_booking")] }),
    ).toThrow(DomainError);
  });
});

describe("paidPercent", () => {
  it("counts only price payments that weren't bounced or refunded", () => {
    expect(
      paidPercent("2000000", [
        { kind: "booking_payment", amountPaid: "200000", status: "paid" },
        { kind: "installment", amountPaid: "100000", status: "bounced" },
        { kind: "dld_fee", amountPaid: "80000", status: "paid" },
        { kind: "installment", amountPaid: "50000", status: "partially_paid" },
      ]),
    ).toBe(12.5);
  });
});
