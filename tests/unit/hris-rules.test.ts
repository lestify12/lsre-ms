import { describe, expect, it } from "vitest";
import { sameCompanySite, siblingOrigin } from "@/lib/hris/hosts";
import { effectiveStatus, hrCan, onProbation, yearsOfService } from "@/lib/hris/rules";

describe("HRIS rules", () => {
  it("gives each HR role the same access as the LUXE-HRIS", () => {
    expect(hrCan({ hrRole: "employee" }, "seeEmployees")).toBe(false);
    expect(hrCan({ hrRole: "finance" }, "seeEmployees")).toBe(true);
    expect(hrCan({ hrRole: "finance" }, "manageEmployees")).toBe(false);
    expect(hrCan({ hrRole: "finance" }, "signFinance")).toBe(true);
    expect(hrCan({ hrRole: "hr" }, "approveLeave")).toBe(true);
    expect(hrCan({ hrRole: "director" }, "approveLeave")).toBe(false);
    expect(hrCan({ hrRole: "director" }, "manageAccounts")).toBe(true);
    expect(hrCan({ hrRole: "hr" }, "manageAccounts")).toBe(false);
    expect(hrCan({ hrRole: "it_head" }, "manageAssets")).toBe(true);
  });

  it("works out probation from the hire date (first 6 months, 365.25-day years)", () => {
    const on = new Date("2026-12-30T00:00:00Z");
    expect(onProbation("2026-07-15", on)).toBe(true);
    expect(onProbation("2026-06-01", on)).toBe(false);
    expect(onProbation(null, on)).toBe(false);
    expect(yearsOfService("2024-12-30", on)).toBeCloseTo(2, 2);
    expect(effectiveStatus({ status: "active", hireDate: "2026-11-01" }, on)).toBe("probation");
    expect(effectiveStatus({ status: "on_leave", hireDate: "2026-11-01" }, on)).toBe("on_leave");
    expect(effectiveStatus({ status: "active", hireDate: "2020-01-01" }, on)).toBe("active");
  });

  it("finds the HRIS and CRM addresses from each other", () => {
    expect(siblingOrigin("crm.luxesignaturerealestate.com", "https", "hris")).toBe("https://hris.luxesignaturerealestate.com");
    expect(siblingOrigin("hris.luxesignaturerealestate.com:3000", "http", "crm")).toBe("http://crm.luxesignaturerealestate.com:3000");
    expect(siblingOrigin("localhost:3000", "http", "hris")).toBeNull();
    expect(siblingOrigin("lsre-ms.vercel.app", "https", "hris")).toBeNull();
  });

  it("lets sign-in go on only to the company's own addresses", () => {
    expect(sameCompanySite("https://hris.luxesignaturerealestate.com/", "https://crm.luxesignaturerealestate.com")).toBe(true);
    expect(sameCompanySite("https://evil.example.com/", "https://crm.luxesignaturerealestate.com")).toBe(false);
    expect(sameCompanySite("http://hris.luxesignaturerealestate.com/", "https://crm.luxesignaturerealestate.com")).toBe(false);
    expect(sameCompanySite("not a url", "https://crm.luxesignaturerealestate.com")).toBe(false);
  });
});
