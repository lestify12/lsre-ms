import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { cancelApproval, decideApproval, listApprovals } from "@/lib/services/approvals";
import { addCommission, createDeal, dealCommissions, markCommissionReceived, replaceSplits } from "@/lib/services/deals";
import { assignLead } from "@/lib/services/leads";
import { requestKyc, reviewKyc } from "@/lib/services/contacts";
import { createPayoutBatch, getPayoutBatch, listPayableSplits, markBatchPaid } from "@/lib/services/payouts";
import { downloadContactExport, requestContactExport } from "@/lib/services/exports";
import { importLeadsCsv } from "@/lib/services/lead-intake";
import { feedListings, feedXml, setPublication, unpublishInvalid } from "@/lib/services/portals";
import { contactByName, errorCode, userByEmail } from "./helpers";

const db = getDb();
afterAll(() => db.destroy());

async function alexListing() {
  const alex = await userByEmail("agent.alex@lsre.example");
  return db
    .selectFrom("listings")
    .select(["id", "reference"])
    .where("status", "=", "active")
    .where("listingAgentId", "=", alex.id)
    .executeTakeFirstOrThrow();
}

async function newSecondaryDeal() {
  const alex = await userByEmail("agent.alex@lsre.example");
  const hannah = await contactByName("Hannah Becker");
  return createDeal(alex, { type: "secondary", listingId: (await alexListing()).id, buyerContactId: hannah.id });
}

async function pendingApprovalFor(entityId: string) {
  return db.selectFrom("approvals").selectAll().where("entityId", "=", entityId).where("status", "=", "pending").executeTakeFirstOrThrow();
}

describe("approvals", () => {
  it("holds a commission discount until the team's manager approves it, and never lets the requester decide", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const marina = await userByEmail("marina.manager@lsre.example");
    const downtown = await userByEmail("downtown.manager@lsre.example");
    const dealId = await newSecondaryDeal();

    expect(await addCommission(alex, dealId, { payer: "buyer", ratePct: 1 })).toBe("pending_approval");
    expect(await dealCommissions(dealId)).toHaveLength(0);
    // A second discount request on the same deal is refused while one is open.
    expect(await errorCode(addCommission(alex, dealId, { payer: "buyer", ratePct: 1.5 }))).toBe("approval_pending");

    const approval = await pendingApprovalFor(dealId);
    expect(approval.kind).toBe("commission_discount");
    expect(await errorCode(decideApproval(alex, approval.id, "approved"))).toBe("approval_not_self");
    expect(await errorCode(decideApproval(downtown, approval.id, "approved"))).toBe("forbidden");
    expect((await listApprovals(marina, { view: "to_decide" })).map((a) => a.id)).toContain(approval.id);

    await decideApproval(marina, approval.id, "approved", "Repeat client");
    const [commission] = await dealCommissions(dealId);
    expect(Number(commission.ratePct)).toBe(1);
    expect(commission.discountApprovalId).toBe(approval.id);
    expect(await errorCode(decideApproval(marina, approval.id, "rejected"))).toBe("approval_decided");

    // The standard rate needs no approval.
    const other = await newSecondaryDeal();
    expect(await addCommission(alex, other, { payer: "buyer", ratePct: 2 })).toBe("applied");
  });

  it("sends an agent's split change for approval and applies it when approved", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const marina = await userByEmail("marina.manager@lsre.example");
    const dealId = await newSecondaryDeal();
    await addCommission(alex, dealId, { payer: "buyer", ratePct: 2 });
    const [commission] = await dealCommissions(dealId);

    const lines = [
      { beneficiary: "agent" as const, userId: alex.id, sharePct: 60 },
      { beneficiary: "company" as const, sharePct: 40 },
    ];
    expect(await replaceSplits(alex, commission.id, lines)).toBe("pending_approval");
    expect((await dealCommissions(dealId))[0].splits.map((s) => Number(s.sharePct)).sort()).toEqual([50, 50]);

    await decideApproval(marina, (await pendingApprovalFor(commission.id)).id, "approved");
    expect((await dealCommissions(dealId))[0].splits.map((s) => Number(s.sharePct)).sort()).toEqual([40, 60]);
  });

  it("moves a lead to another team only after management approves", async () => {
    const marina = await userByEmail("marina.manager@lsre.example");
    const priya = await userByEmail("agent.priya@lsre.example");
    const ceo = await userByEmail("ceo@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const contact = await db
      .insertInto("contacts")
      .values({ kind: "individual", fullName: "Cross Team Test", ownerUserId: alex.id, source: "website" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const lead = await db
      .insertInto("leads")
      .values({ contactId: contact.id, leadType: "secondary_buyer", source: "website", status: "new", ownerUserId: alex.id, teamId: alex.teamId, assignedAt: new Date(), propertyTypes: [], communityIds: [] })
      .returning("id")
      .executeTakeFirstOrThrow();

    expect(await assignLead(marina, lead.id, priya.id)).toBe("pending_approval");
    const approval = await pendingApprovalFor(lead.id);
    // Sales managers don't decide cross-team moves.
    const downtown = await userByEmail("downtown.manager@lsre.example");
    expect(await errorCode(decideApproval(downtown, approval.id, "approved"))).toBe("forbidden");

    await decideApproval(ceo, approval.id, "approved");
    const moved = await db.selectFrom("leads").select(["ownerUserId", "teamId"]).where("id", "=", lead.id).executeTakeFirstOrThrow();
    expect(moved.ownerUserId).toBe(priya.id);
    expect(moved.teamId).toBe(priya.teamId);
    const client = await db.selectFrom("contacts").select("ownerUserId").where("id", "=", contact.id).executeTakeFirstOrThrow();
    expect(client.ownerUserId).toBe(priya.id);
  });

  it("keeps a high-risk client's KYC pending until management signs off", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const compliance = await userByEmail("compliance@lsre.example");
    const ceo = await userByEmail("ceo@lsre.example");
    const contact = await db
      .insertInto("contacts")
      .values({ kind: "individual", fullName: "High Risk Test", ownerUserId: alex.id, source: "referral" })
      .returning("id")
      .executeTakeFirstOrThrow();
    const review = {
      decision: "approved" as const,
      cddLevel: "enhanced" as const,
      risk: "high" as const,
      isPep: true,
      sanctionsResult: "clear" as const,
      sourceOfFunds: "Business sale",
      sourceOfWealth: "Family business",
    };

    const first = await requestKyc(alex, contact.id, { cddLevel: "enhanced" });
    expect(await reviewKyc(compliance, first, review)).toBe("pending_approval");
    const status = async (id: string) => (await db.selectFrom("kycChecks").select("status").where("id", "=", id).executeTakeFirstOrThrow()).status;
    expect(await status(first)).toBe("pending");

    // Withdrawn: still pending, and compliance can't review it twice.
    await cancelApproval(compliance, (await pendingApprovalFor(first)).id);
    expect(await status(first)).toBe("pending");

    const second = await requestKyc(alex, contact.id, { cddLevel: "enhanced" });
    await reviewKyc(compliance, second, review);
    await decideApproval(ceo, (await pendingApprovalFor(second)).id, "approved");
    expect(await status(second)).toBe("approved");
  });
});

describe("payouts", () => {
  it("pays agents only after management approves the batch, and locks the split", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const finance = await userByEmail("finance@lsre.example");
    const ceo = await userByEmail("ceo@lsre.example");
    const dealId = await newSecondaryDeal();
    await addCommission(alex, dealId, { payer: "buyer", ratePct: 2 });
    const [commission] = await dealCommissions(dealId);

    expect(await errorCode(createPayoutBatch(finance, { periodLabel: "Test", splitIds: commission.splits.map((s) => s.id) }))).toBe("split_not_payable");
    await markCommissionReceived(finance, commission.id, {
      receivedAmount: Number(commission.amount) + Number(commission.vatAmount),
      receivedOn: "2026-12-01",
    });
    const payable = (await listPayableSplits(finance)).filter((s) => commission.splits.some((c) => c.id === s.id));
    expect(payable).toHaveLength(1); // the company's share is never paid out

    expect(await errorCode(createPayoutBatch(alex, { periodLabel: "Test", splitIds: [payable[0].id] }))).toBe("forbidden");
    const batchId = await createPayoutBatch(finance, { periodLabel: "December 2026", splitIds: [payable[0].id] });
    expect(await errorCode(markBatchPaid(finance, batchId, {}))).toBe("payout_not_approved");
    expect(await errorCode(replaceSplits(ceo, commission.id, [{ beneficiary: "company", sharePct: 100 }]))).toBe("splits_in_payout");

    const approval = await pendingApprovalFor(batchId);
    expect(await errorCode(decideApproval(finance, approval.id, "approved"))).toBe("approval_not_self");
    await decideApproval(ceo, approval.id, "approved");
    await markBatchPaid(finance, batchId, { paymentReference: "WPS-123" });

    const batch = await getPayoutBatch(finance, batchId);
    expect(batch?.status).toBe("paid");
    const split = await db.selectFrom("commissionSplits").select("payoutStatus").where("id", "=", payable[0].id).executeTakeFirstOrThrow();
    expect(split.payoutStatus).toBe("paid");
  });

  it("returns the splits to the payable list when a batch is rejected", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const finance = await userByEmail("finance@lsre.example");
    const ceo = await userByEmail("ceo@lsre.example");
    const dealId = await newSecondaryDeal();
    await addCommission(alex, dealId, { payer: "buyer", ratePct: 2 });
    const [commission] = await dealCommissions(dealId);
    await markCommissionReceived(finance, commission.id, { receivedAmount: 1e9, receivedOn: "2026-12-01" });
    const split = commission.splits.find((s) => s.beneficiary !== "company")!;

    const batchId = await createPayoutBatch(finance, { periodLabel: "Rejected", splitIds: [split.id] });
    await decideApproval(ceo, (await pendingApprovalFor(batchId)).id, "rejected", "Wrong period");
    expect((await listPayableSplits(finance)).map((s) => s.id)).toContain(split.id);
  });
});

describe("contact export", () => {
  it("downloads once, after approval, with a watermark and no ID numbers", async () => {
    const marina = await userByEmail("marina.manager@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const ceo = await userByEmail("ceo@lsre.example");

    expect(await errorCode(requestContactExport(alex, {}))).toBe("forbidden");
    const approvalId = await requestContactExport(marina, { q: "Hannah" }, "Event follow-up");
    expect(await errorCode(downloadContactExport(marina, approvalId))).toBe("export_not_approved");
    await decideApproval(ceo, approvalId, "approved");
    expect(await errorCode(downloadContactExport(ceo, approvalId))).toBe("not_found");

    const { csv } = await downloadContactExport(marina, approvalId);
    const firstLine = csv.replace(/^﻿/, "").split("\r\n")[0];
    expect(firstLine).toContain("Exported by James Carter <marina.manager@lsre.example>");
    expect(firstLine).toContain(approvalId);
    expect(csv).toContain("Hannah Becker");
    expect(csv).not.toContain("C01X00T47");
    expect(await errorCode(downloadContactExport(marina, approvalId))).toBe("export_already_downloaded");

    const logged = await db.selectFrom("dataExports").select("rowCount").where("approvalId", "=", approvalId).executeTakeFirstOrThrow();
    expect(logged.rowCount).toBe(1);
  });
});

describe("lead intake", () => {
  it("imports a CSV: matches contacts, skips repeats, routes listing enquiries and reports bad rows", async () => {
    const marina = await userByEmail("marina.manager@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const listing = await alexListing();
    const csv = [
      "name,phone,email,source,type,reference,listing_reference,budget_max,message",
      "New Import Buyer,+971 55 000 1111,new.import@example.com,bayut,secondary_buyer,BY-1,,2500000,Looking in JLT",
      `Hannah Becker,+971 50 111 2233,,property_finder,secondary_buyer,PF-1,${listing.reference},,Is it still available?`,
      ",,nobody@example.com,website,,,,,",
    ].join("\n");

    const report = await importLeadsCsv(marina, csv, { defaultSource: "website", teamId: null, mode: "pool" });
    expect(report.created).toBe(2);
    expect(report.contactsReused).toBe(1);
    expect(report.errors.map((e) => e.row)).toEqual([4]);

    const routed = await db
      .selectFrom("leads")
      .select(["ownerUserId", "teamId", "enquiry"])
      .where("source", "=", "property_finder")
      .where("sourceReference", "=", "PF-1")
      .executeTakeFirstOrThrow();
    expect(routed.ownerUserId).toBe(alex.id);
    expect(routed.enquiry).toBe("Is it still available?");

    // Sales managers import into their own team, here to the pool.
    const pooled = await db.selectFrom("leads").select(["ownerUserId", "teamId"]).where("sourceReference", "=", "BY-1").executeTakeFirstOrThrow();
    expect(pooled.ownerUserId).toBeNull();
    expect(pooled.teamId).toBe(marina.teamId);

    const again = await importLeadsCsv(marina, csv, { defaultSource: "website", teamId: null, mode: "pool" });
    expect(again.created).toBe(0);
    expect(again.duplicates).toBe(2);

    const agentImport = importLeadsCsv(alex, csv, { defaultSource: "website", teamId: null, mode: "pool" });
    expect(await errorCode(agentImport)).toBe("forbidden");
  });
});

describe("portal feeds", () => {
  it("needs photos to publish, and drops a listing from the feed once its permit expires", async () => {
    const coordinator = await userByEmail("listings@lsre.example");
    const listing = await alexListing();
    expect(await errorCode(setPublication(coordinator, listing.id, "bayut", true))).toBe("listing_needs_photos");

    await db.insertInto("listingMedia").values({ listingId: listing.id, storageKey: "test/photo.jpg" }).execute();
    await setPublication(coordinator, listing.id, "bayut", true);
    const feed = await feedListings("bayut");
    expect(feed.map((l) => l.id)).toContain(listing.id);
    const xml = feedXml("bayut", feed, "https://crm.example");
    expect(xml).toContain(`<reference_number>${listing.reference}</reference_number>`);
    expect(xml).toContain("https://crm.example/api/media/");

    const original = await db.selectFrom("listings").select("permitExpiry").where("id", "=", listing.id).executeTakeFirstOrThrow();
    await db.updateTable("listings").set({ permitExpiry: "2020-01-01" }).where("id", "=", listing.id).execute();
    expect((await feedListings("bayut")).map((l) => l.id)).not.toContain(listing.id);
    expect(await unpublishInvalid()).toBeGreaterThanOrEqual(1);
    const pub = await db.selectFrom("listingPublications").select("status").where("listingId", "=", listing.id).where("portal", "=", "bayut").executeTakeFirstOrThrow();
    expect(pub.status).toBe("unpublished");

    await db.updateTable("listings").set({ permitExpiry: original.permitExpiry }).where("id", "=", listing.id).execute();
    await db.deleteFrom("listingMedia").where("listingId", "=", listing.id).execute();
  });
});
