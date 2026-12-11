import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { changeListingStatus, createListing } from "@/lib/services/listings";
import { createPaymentPlan, parseUnitRows, setUnitStatus, upsertUnits } from "@/lib/services/projects";
import { setFeeRule } from "@/lib/services/admin";
import { feeRule } from "@/lib/services/fee-rules";
import { addDays, todayInDubai } from "@/lib/format";
import { contactByName, errorCode, userByEmail } from "./helpers";

const db = getDb();
afterAll(() => db.destroy());

describe("listings", () => {
  it("can only go live with an unexpired Form A and advertising permit", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const khalid = await contactByName("Khalid Al Mansoori");
    const community = await db.selectFrom("communities").select("id").executeTakeFirstOrThrow();
    const today = todayInDubai();
    const base = {
      property: { communityId: community.id, newBuildingName: "Rule Test Tower", unitNumber: "101", propertyType: "apartment" as const, tenure: "freehold" as const },
      sellerContactId: khalid.id,
    };
    const listingId = await createListing(alex, { ...base, listing: { askingPrice: 1_000_000, listingAgentId: alex.id, isExclusive: false } });
    expect(await errorCode(changeListingStatus(alex, listingId, "active"))).toBe("listing_needs_form_a_and_permit");

    const expired = await createListing(alex, {
      ...base,
      property: { ...base.property, unitNumber: "102" },
      listing: {
        askingPrice: 1_000_000,
        listingAgentId: alex.id,
        isExclusive: false,
        sellerAgreementSignedOn: addDays(today, -100),
        sellerAgreementExpiry: addDays(today, 30),
        permitNumber: "123",
        permitExpiry: addDays(today, -1),
      },
    });
    expect(await errorCode(changeListingStatus(alex, expired, "active"))).toBe("permit_expired");

    // Another agent can't change Alex's listing.
    const priya = await userByEmail("agent.priya@lsre.example");
    expect(await errorCode(changeListingStatus(priya, listingId, "withdrawn"))).toBe("forbidden");
  });
});

describe("projects", () => {
  it("parses pasted price-list rows", () => {
    const { units, badLines } = parseUnitRows("Unit\tType\tBeds\tSize\tFloor\tView\tPrice\nA-1\tVilla\t4\t3,500\tG\tPark\t5,250,000\nA-2,Apartment,studio,410,3,,\"720,000\"\nbroken row");
    expect(badLines).toEqual([4]);
    expect(units).toHaveLength(2);
    expect(units[0]).toMatchObject({ unitNumber: "A-1", propertyType: "villa", bedrooms: 4, sizeSqft: 3500, price: 5_250_000 });
    expect(units[1]).toMatchObject({ unitNumber: "A-2", propertyType: "apartment", bedrooms: 0, price: 720_000 });
  });

  it("rejects a payment plan that doesn't total 100% and lets agents hold units", async () => {
    const coordinator = await userByEmail("listings@lsre.example");
    const ivan = await userByEmail("agent.ivan@lsre.example");
    const project = await db.selectFrom("projects").select("id").where("name", "=", "Horizon Park Residences").executeTakeFirstOrThrow();
    expect(
      await errorCode(
        createPaymentPlan(coordinator, project.id, "Bad plan", [
          { label: "Booking", percent: 10, trigger: "on_booking" },
          { label: "Handover", percent: 80, trigger: "on_handover" },
        ]),
      ),
    ).toBe("plan_must_total_100");
    expect(await errorCode(upsertUnits(ivan, project.id, []))).toBe("forbidden");

    await upsertUnits(coordinator, project.id, [{ unitNumber: "HOLD-1", propertyType: "apartment", price: 900_000 }]);
    const unit = await db.selectFrom("projectUnits").select("id").where("unitNumber", "=", "HOLD-1").executeTakeFirstOrThrow();
    await setUnitStatus(ivan, unit.id, "hold");
    expect(await errorCode(setUnitStatus(ivan, unit.id, "hold"))).toBe("unit_not_available");
    expect(await errorCode(setUnitStatus(ivan, unit.id, "release"))).toBe("forbidden");
  });
});

describe("fee rules", () => {
  it("keeps history when a new value takes effect", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const from = addDays(todayInDubai(), 10);
    // The seed keeps fee rules, so undo anything an earlier run added.
    const reset = async () => {
      await db.deleteFrom("feeRules").where("key", "=", "dld_transfer_fee_pct").where("effectiveFrom", ">", todayInDubai()).execute();
      await db.updateTable("feeRules").set({ effectiveTo: null }).where("key", "=", "dld_transfer_fee_pct").execute();
    };
    await reset();
    await setFeeRule(admin, { key: "dld_transfer_fee_pct", value: 4.5, effectiveFrom: from });
    expect(await feeRule("dld_transfer_fee_pct")).toBe(4);
    expect(await feeRule("dld_transfer_fee_pct", db, from)).toBe(4.5);
    expect(await errorCode(setFeeRule(admin, { key: "dld_transfer_fee_pct", value: 5, effectiveFrom: from }))).toBe("duplicate");
    await reset();
  });
});
