import { describe, expect, it } from "vitest";
import { daysUntil, documentMime, expiryState, isSensitiveCategory } from "@/lib/hris/documents";

describe("HRIS documents rules", () => {
  it("allows PDFs, Word files and pictures only", () => {
    expect(documentMime("Passport.PDF")).toBe("application/pdf");
    expect(documentMime("contract.docx")).toContain("wordprocessingml");
    expect(documentMime("id.jpeg")).toBe("image/jpeg");
    expect(documentMime("run.exe")).toBeNull();
    expect(documentMime("noext")).toBeNull();
  });

  it("encrypts identity documents", () => {
    for (const c of ["Passport", "Visa", "Emirates ID", "Labour card", "Residence permit"]) expect(isSensitiveCategory(c)).toBe(true);
    for (const c of ["Contract", "Certificate", "Offer letter", "Video"]) expect(isSensitiveCategory(c)).toBe(false);
  });

  it("marks expired and soon-to-expire documents", () => {
    expect(daysUntil("2027-01-10", "2027-01-01")).toBe(9);
    expect(expiryState(null, "2027-01-01")).toBeNull();
    expect(expiryState("2026-12-31", "2027-01-01")).toBe("expired");
    expect(expiryState("2027-01-01", "2027-01-01")).toBe("soon");
    expect(expiryState("2027-03-02", "2027-01-01")).toBe("soon");
    expect(expiryState("2027-03-03", "2027-01-01")).toBe("ok");
  });
});
