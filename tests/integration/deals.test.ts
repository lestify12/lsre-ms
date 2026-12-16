import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  addCommission,

  addPayment,
  createDeal,
  dealCommissions,
  dealPayments,
  generateSchedule,
  getDeal,
  moveDealStage,
  recordPayment,
} from "@/lib/services/deals";
import { contactByName, errorCode, userByEmail } from "./helpers";

const db = getDb();
afterAll(() => db.destroy());

async function seededListingId() {
  return (await db.selectFrom("listings").select("id").where("status", "=", "active").executeTakeFirstOrThrow()).id;
}

describe("secondary deal", () => {
  it("runs from viewing to form B, and blocks closing without commission", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const hannah = await contactByName("Hannah Becker");
    const dealId = await createDeal(alex, { type: "secondary", listingId: await seededListingId(), buyerContactId: hannah.id, finance: "cash" });

    const deal = await getDeal(alex, dealId);
    expect(deal?.stage).toBe("viewing");
    expect(deal?.reference).toMatch(/^D-\d{6}$/);
    expect(Number(deal?.agreedPrice)).toBeGreaterThan(0);

    // Seller is copied from the property owners; checklist is created.
    const parties = await db.selectFrom("dealParties").select("role").where("dealId", "=", dealId).execute();
    expect(parties.map((p) => p.role).sort()).toEqual(["buyer", "seller"]);
    const checklist = await db.selectFrom("dealChecklistItems").select("id").where("dealId", "=", dealId).execute();
    expect(checklist.length).toBeGreaterThan(10);

    await moveDealStage(alex, dealId, "form_b_signed");
    expect(await errorCode(moveDealStage(alex, dealId, "viewing"))).toBe("invalid_stage_transition");
    expect(await errorCode(moveDealStage(alex, dealId, "closed"))).toBe("commission_required");
    expect(await errorCode(moveDealStage(alex, dealId, "fallen_through"))).toBe("exit_reason_required");

    // MOU signed puts the listing under offer.
    await moveDealStage(alex, dealId, "mou_signed");
    const listing = await db.selectFrom("listings").select("status").where("id", "=", deal!.listingId!).executeTakeFirstOrThrow();
    expect(listing.status).toBe("under_offer");

    // Commission at 2% plus 5% VAT, split by the agent's Senior tier (50%).
    await addCommission(alex, dealId, { payer: "buyer", ratePct: 2 });
    const [commission] = await dealCommissions(dealId);
    expect(Number(commission.amount)).toBeCloseTo(Number(deal!.agreedPrice) * 0.02, 2);
    expect(Number(commission.vatAmount)).toBeCloseTo(Number(commission.amount) * 0.05, 2);
    const shares = commission.splits.map((s) => Number(s.sharePct)).sort();
    expect(shares).toEqual([50, 50]);
    const splitTotal = commission.splits.reduce((sum, s) => sum + Number(s.amount), 0);
    expect(splitTotal).toBeCloseTo(Number(commission.amount), 2);

    // Falling through puts the listing back on the market.
    await moveDealStage(alex, dealId, "fallen_through", { exitReason: "Buyer withdrew" });
    const after = await db.selectFrom("listings").select("status").where("id", "=", deal!.listingId!).executeTakeFirstOrThrow();
    expect(after.status).toBe("active");
  });

  it("doesn't require KYC to move past the offer (KYC was removed)", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const marco = await db
      .insertInto("contacts")
      .values({ kind: "individual", fullName: "Gate Test Buyer", ownerUserId: alex.id, source: "website" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const dealId = await createDeal(alex, { type: "secondary", listingId: await seededListingId(), buyerContactId: marco.id });
    await moveDealStage(alex, dealId, "offer_accepted");
    await moveDealStage(alex, dealId, "form_b_signed");
    expect((await getDeal(alex, dealId))?.stage).toBe("form_b_signed");
  });

  it("raises an AML report for a cash payment at the threshold", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const hannah = await contactByName("Hannah Becker");
    const dealId = await createDeal(alex, { type: "secondary", listingId: await seededListingId(), buyerContactId: hannah.id });
    await addPayment(alex, dealId, { kind: "security_deposit", payerContactId: hannah.id, amountDue: 55_000, amountPaid: 55_000, method: "cash" });
    const reports = await db.selectFrom("amlReports").select(["reason", "contactId"]).where("dealId", "=", dealId).execute();
    expect(reports).toHaveLength(1);
    expect(reports[0].contactId).toBe(hannah.id);
  });

  it("hides a deal from agents who are not on it", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const priya = await userByEmail("agent.priya@lsre.example");
    const marinaManager = await userByEmail("marina.manager@lsre.example");
    const dealId = await createDeal(alex, { type: "secondary", listingId: await seededListingId() });
    expect(await getDeal(priya, dealId)).toBeUndefined();
    expect(await getDeal(marinaManager, dealId)).toBeDefined();
    expect(await errorCode(moveDealStage(priya, dealId, "offer_accepted"))).toBe("forbidden");
  });
});

describe("off-plan deal", () => {
  it("reserves the unit, builds the schedule, refuses company-held instalments and makes commission eligible at the threshold", async () => {
    const ivan = await userByEmail("agent.ivan@lsre.example");
    const finance = await userByEmail("finance@lsre.example");
    const project = await db.selectFrom("projects").select("id").where("name", "=", "Creekside Vista").executeTakeFirstOrThrow();
    const unit = await db.selectFrom("projectUnits").select(["id", "price"]).where("projectId", "=", project.id).where("status", "=", "available").executeTakeFirstOrThrow();
    const plan = await db.selectFrom("paymentPlans").select("id").where("projectId", "=", project.id).executeTakeFirstOrThrow();
    const buyer = await db
      .insertInto("contacts")
      .values({ kind: "individual", fullName: "Offplan Test Buyer", ownerUserId: ivan.id, source: "developer_event" })
      .returning("id")
      .executeTakeFirstOrThrow();

    const dealId = await createDeal(ivan, { type: "offplan", projectUnitId: unit.id, paymentPlanId: plan.id, buyerContactId: buyer.id });
    const reserved = await db.selectFrom("projectUnits").select("status").where("id", "=", unit.id).executeTakeFirstOrThrow();
    expect(reserved.status).toBe("reserved");

    // Second deal on the same unit is refused.
    expect(await errorCode(createDeal(ivan, { type: "offplan", projectUnitId: unit.id }))).toBe("unit_not_available");

    await generateSchedule(ivan, dealId);
    const schedule = await dealPayments(dealId);
    const total = schedule.reduce((sum, p) => sum + Number(p.amountDue), 0);
    expect(total).toBeCloseTo(Number(unit.price), 2);
    expect(schedule.every((p) => p.payee === "developer_escrow")).toBe(true);

    expect(await errorCode(addPayment(ivan, dealId, { kind: "installment", amountDue: 1000, heldByCompany: true }))).toBe("offplan_money_to_escrow");

    await addCommission(ivan, dealId, { payer: "developer", ratePct: 5 });
    expect((await dealCommissions(dealId))[0].status).toBe("expected");

    // Pay the booking instalment (first milestone): commission becomes eligible once 20% is paid.
    const booking = schedule.find((p) => p.kind === "booking_payment")!;
    await recordPayment(finance, booking.id, { amountPaid: Number(booking.amountDue), method: "bank_transfer" });
    const paidPct = (Number(booking.amountDue) / Number(unit.price)) * 100;
    const status = (await dealCommissions(dealId))[0].status;
    expect(status).toBe(paidPct >= 20 ? "eligible" : "expected");

    await moveDealStage(ivan, dealId, "cancelled", { exitReason: "Buyer changed mind" });
    const released = await db.selectFrom("projectUnits").select("status").where("id", "=", unit.id).executeTakeFirstOrThrow();
    expect(released.status).toBe("available");

  });
});
