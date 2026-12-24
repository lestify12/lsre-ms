import { describe, expect, it } from "vitest";
import { greetingName, listingMessage, slotsMessage, viewingSlots } from "@/lib/wa-quick";

describe("viewingSlots", () => {
  // Thursday 24 Dec 2026, 09:00 Dubai.
  const now = new Date("2026-12-24T05:00:00Z");

  it("offers times at least 3 hours ahead, at most two a day", () => {
    const slots = viewingSlots([], now);
    expect(slots.map((s) => s.toISOString())).toEqual(["2026-12-24T08:00:00.000Z", "2026-12-24T11:00:00.000Z", "2026-12-25T06:00:00.000Z"]);
  });

  it("skips times close to something already planned", () => {
    const slots = viewingSlots([new Date("2026-12-24T08:30:00Z")], now);
    expect(slots[0]!.toISOString()).toBe("2026-12-24T11:00:00.000Z");
  });
});

describe("messages", () => {
  it("doesn't greet a placeholder name", () => {
    expect(greetingName("Caller +971501234567")).toBeNull();
    expect(greetingName("Hannah Becker")).toBe("Hannah");
  });

  it("writes the slots in the client's language", () => {
    const d = [new Date("2026-12-26T07:00:00Z")];
    expect(slotsMessage("en", "Hannah", d)).toContain("Hi Hannah,");
    expect(slotsMessage("en", "Hannah", d)).toContain("11:00");
    expect(slotsMessage("ar", null, d)).toContain("مرحباً");
  });

  it("writes a listing with price, size and link", () => {
    const text = listingMessage("en", {
      reference: "LS-1",
      purpose: "rent",
      title: null,
      typeLabel: "Apartment",
      bedrooms: 0,
      sizeSqft: 500,
      price: 80000,
      place: "Marina Gate, Dubai Marina",
      url: "https://example.com/properties/LS-1",
    });
    expect(text).toContain("*Apartment in Marina Gate, Dubai Marina*");
    expect(text).toContain("AED 80,000 a year · Studio · 500 sq ft");
    expect(text).toContain("https://example.com/properties/LS-1");
  });
});
