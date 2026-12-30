import { describe, expect, it } from "vitest";
import { assetDescription, ddmmyyyy, defaultTerms, handoverTerms } from "@/lib/hris/assets";

describe("HRIS asset rules", () => {
  it("gives phones and SIM cards the SIM terms", () => {
    expect(defaultTerms({ name: "iPhone 15", category: "Mobile phone" })).toBe("sim");
    expect(defaultTerms({ name: "Du SIM", category: null })).toBe("sim");
    expect(defaultTerms({ name: "MacBook Air", category: "Laptop" })).toBe("general");
  });

  it("describes the asset and dates the letter dd-mm-yyyy", () => {
    expect(assetDescription({ category: "Laptop", serial: "C02X", tag: "AST-00001" })).toBe("Laptop · S/N: C02X · AST-00001");
    expect(assetDescription({ category: null, serial: null, tag: "AST-00002" })).toBe("AST-00002");
    expect(ddmmyyyy("2026-12-30")).toBe("30-12-2026");
  });

  it("names the company in the terms and adds the WhatsApp note only for SIM cards", () => {
    const sim = handoverTerms("sim", "Luxe Signature Real Estate L.L.C");
    const gen = handoverTerms("general", "Luxe Signature Real Estate L.L.C");
    expect(sim.note).toMatch(/WhatsApp/);
    expect(gen.note).toBeNull();
    expect(gen.clauses.at(-1)?.[1]).toContain("Luxe Signature Real Estate L.L.C");
    expect(JSON.stringify([sim, gen])).not.toMatch(/Holiday Homes/);
  });
});
