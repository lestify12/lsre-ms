import { describe, expect, it } from "vitest";
import { allowedNextStages, canMove, checklistFor } from "@/lib/domain/deal-stages";
import { isStale, pickAgent } from "@/lib/domain/lead-routing";
import { brnExpired, can, canSeeOwnedRecord, recordScope } from "@/lib/auth/permissions";
import { addMonths, todayInDubai } from "@/lib/format";

describe("deal stages", () => {
  it("allows forward skips, one step back and exit", () => {
    expect(allowedNextStages("secondary", "mou_signed")).toEqual([
      "mortgage_valuation",
      "noc_obtained",
      "mortgage_clearance",
      "transfer_scheduled",
      "transferred",
      "closed",
      "form_b_signed",
      "fallen_through",
    ]);
    expect(canMove("offplan", "booked", "mou_signed")).toBe(false);
    expect(allowedNextStages("offplan", "closed")).toEqual([]);
  });
  it("creates a checklist for each deal type", () => {
    expect(checklistFor("offplan")[0]).toEqual({ stage: "eoi", label: "eoi_paid" });
    expect(checklistFor("secondary").some((i) => i.label === "noc_received")).toBe(true);
  });
});

describe("lead routing", () => {
  const today = "2027-01-10";
  it("picks the agent who waited longest, skipping expired BRNs", () => {
    const id = pickAgent(
      [
        { id: "recent", lastLeadAssignedAt: new Date("2027-01-09"), brn: "1", brnExpiry: null },
        { id: "expired", lastLeadAssignedAt: null, brn: "2", brnExpiry: "2027-01-01" },
        { id: "older", lastLeadAssignedAt: new Date("2027-01-01"), brn: "3", brnExpiry: "2028-01-01" },
      ],
      today,
    );
    expect(id).toBe("older");
    expect(pickAgent([], today)).toBeNull();
  });
  it("marks leads stale after the configured days", () => {
    const now = new Date("2027-01-10T12:00:00Z");
    const base = { assignedAt: null, createdAt: new Date("2027-01-01T00:00:00Z") };
    expect(isStale({ ...base, status: "new", lastActivityAt: new Date("2027-01-06T00:00:00Z") }, now, 3, 14)).toBe(true);
    expect(isStale({ ...base, status: "qualified", lastActivityAt: new Date("2027-01-06T00:00:00Z") }, now, 3, 14)).toBe(false);
    expect(isStale({ ...base, status: "lost", lastActivityAt: null }, now, 3, 14)).toBe(false);
  });
});

describe("permissions", () => {
  it("lets agents read their team's records but change only their own; managers read and change their team's", () => {
    const agent = { id: "a", role: "agent" as const, teamId: "t1" };
    const manager = { id: "m", role: "sales_manager" as const, teamId: "t1" };
    expect(recordScope(agent)).toBe("team");
    expect(recordScope(agent, "write")).toBe("own");
    expect(canSeeOwnedRecord(agent, "b", "t1")).toBe(true);
    expect(canSeeOwnedRecord(agent, "b", "t1", "write")).toBe(false);
    expect(canSeeOwnedRecord(agent, "a", "t1", "write")).toBe(true);
    expect(canSeeOwnedRecord(agent, "c", "t2")).toBe(false);
    expect(canSeeOwnedRecord(manager, "b", "t1", "write")).toBe(true);
    expect(canSeeOwnedRecord(manager, "b", "t1")).toBe(true);
    expect(canSeeOwnedRecord(manager, "c", "t2")).toBe(false);
    expect(canSeeOwnedRecord({ id: "x", role: "compliance", teamId: null }, "c", "t2")).toBe(true);
  });
  it("limits compliance review (AML reports) to compliance and admin", () => {
    expect(can({ role: "agent" }, "reviewCompliance")).toBe(false);
    expect(can({ role: "compliance" }, "reviewCompliance")).toBe(true);
  });
  it("treats a missing or past BRN as expired", () => {
    expect(brnExpired({ brn: null, brnExpiry: null }, "2027-01-01")).toBe(true);
    expect(brnExpired({ brn: "1", brnExpiry: "2026-12-31" }, "2027-01-01")).toBe(true);
    expect(brnExpired({ brn: "1", brnExpiry: "2027-01-01" }, "2027-01-01")).toBe(false);
  });
});

describe("dates", () => {
  it("clamps month arithmetic and uses Dubai's date", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(todayInDubai(new Date("2027-01-01T21:00:00Z"))).toBe("2027-01-02");
  });
});
