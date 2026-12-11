import { describe, expect, it } from "vitest";
import { eligibilityDate, lastMonths, nextMonths, type ForecastPayment } from "@/lib/domain/commission-forecast";
import { dubaiDateTime } from "@/lib/services/activities";
import { dialDigits } from "@/lib/services/today";

const pay = (kind: ForecastPayment["kind"], amountDue: number, dueDate: string | null, status = "scheduled", amountPaid = 0): ForecastPayment => ({
  kind,
  amountDue,
  amountPaid,
  dueDate,
  status,
});

describe("eligibilityDate", () => {
  const today = "2026-12-11";

  it("is today when the buyer has already paid the threshold", () => {
    expect(eligibilityDate(1_000_000, 20, [pay("booking_payment", 200_000, "2026-10-01", "paid", 200_000)], today)).toBe(today);
  });

  it("is the due date of the instalment that reaches the threshold", () => {
    const payments = [
      pay("booking_payment", 100_000, "2026-10-01", "paid", 100_000),
      pay("installment", 100_000, "2027-03-01"),
      pay("installment", 100_000, "2027-09-01"),
    ];
    expect(eligibilityDate(1_000_000, 20, payments, today)).toBe("2027-03-01");
    expect(eligibilityDate(1_000_000, 30, payments, today)).toBe("2027-09-01");
    expect(eligibilityDate(1_000_000, 40, payments, today)).toBeNull();
  });

  it("treats an overdue instalment as due today, and ignores fees and bounced cheques", () => {
    const payments = [
      pay("installment", 200_000, "2026-11-01", "bounced"),
      pay("dld_fee", 40_000, "2026-10-01", "paid", 40_000),
      pay("installment", 200_000, "2026-11-15", "due"),
    ];
    expect(eligibilityDate(1_000_000, 20, payments, today)).toBe(today);
    expect(eligibilityDate(1_000_000, 20, payments.slice(0, 2), today)).toBeNull();
  });
});

describe("month lists", () => {
  it("cross year boundaries", () => {
    expect(lastMonths("2026-02-28", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
    expect(nextMonths("2026-11-30", 3)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});

describe("dubaiDateTime", () => {
  it("reads times without a zone as Dubai time", () => {
    expect(dubaiDateTime("2026-12-11T10:00").toISOString()).toBe("2026-12-11T06:00:00.000Z");
    expect(dubaiDateTime("2026-12-11").toISOString()).toBe("2026-12-10T20:00:00.000Z");
    expect(dubaiDateTime("2026-12-11T10:00:00Z").toISOString()).toBe("2026-12-11T10:00:00.000Z");
  });
});

describe("dialDigits", () => {
  it("keeps the digits of a phone number", () => {
    expect(dialDigits("+971 50 111 2233")).toBe("971501112233");
    expect(dialDigits("12")).toBeNull();
    expect(dialDigits(null)).toBeNull();
  });
});
