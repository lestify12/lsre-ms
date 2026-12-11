import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { canAccessContact, getContact, listContacts, requestKyc, updateContact } from "@/lib/services/contacts";
import { changeLeadStatus, getLead, listLeads, updateLeadRequirements } from "@/lib/services/leads";
import { createDeal, getDeal, listDeals, moveDealStage } from "@/lib/services/deals";
import { canReachOwner } from "@/lib/services/access";
import { readDocument, uploadDocument } from "@/lib/services/documents";
import { contactByName, errorCode, userByEmail } from "./helpers";

const db = getDb();
afterAll(() => db.destroy());

// Alex and Noura are both on Marina & Palm; Priya is on Downtown & Business Bay.
describe("team visibility for agents", () => {
  it("lets an agent open a teammate's client and lead but not change them", async () => {
    const noura = await userByEmail("agent.noura@lsre.example");
    const priya = await userByEmail("agent.priya@lsre.example");
    const hannah = await contactByName("Hannah Becker");
    const lead = await db.selectFrom("leads").select("id").where("contactId", "=", hannah.id).executeTakeFirstOrThrow();

    expect(await getContact(noura, hannah.id)).not.toBeNull();
    expect((await listContacts(noura, { q: "Hannah" })).rows.map((r) => r.id)).toContain(hannah.id);
    expect(await getLead(noura, lead.id)).toBeDefined();
    expect((await listLeads(noura, { view: "all" })).rows.map((r) => r.id)).toContain(lead.id);

    expect(await errorCode(updateContact(noura, hannah.id, { kind: "individual", fullName: "Changed", source: "website" }))).toBe("forbidden");
    expect(await errorCode(requestKyc(noura, hannah.id, { cddLevel: "standard" }))).toBe("forbidden");
    expect(await errorCode(updateLeadRequirements(noura, lead.id, { propertyTypes: [], communityIds: [] }))).toBe("forbidden");
    expect(await errorCode(changeLeadStatus(noura, lead.id, "lost"))).toBe("forbidden");
    expect(await canAccessContact(noura, hannah.id, "write")).toBe(false);

    // Other teams stay hidden.
    expect(await getContact(priya, hannah.id)).toBeNull();
    expect(await getLead(priya, lead.id)).toBeFalsy();
  });

  it("lets an agent open a teammate's deal but not move it or use the client on their own deal", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const noura = await userByEmail("agent.noura@lsre.example");
    const hannah = await contactByName("Hannah Becker");
    const listing = await db.selectFrom("listings").select("id").where("status", "=", "active").executeTakeFirstOrThrow();
    const dealId = await createDeal(alex, { type: "secondary", listingId: listing.id });

    expect(await getDeal(noura, dealId)).toBeDefined();
    expect((await listDeals(noura, { view: "open" })).rows.map((r) => r.id)).toContain(dealId);
    expect(await errorCode(moveDealStage(noura, dealId, "offer_accepted"))).toBe("forbidden");
    expect(await errorCode(createDeal(noura, { type: "secondary", listingId: listing.id, buyerContactId: hannah.id }))).toBe("invalid_reference");
  });

  it("hides a teammate's client's ID scans but not their other documents", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const noura = await userByEmail("agent.noura@lsre.example");
    const compliance = await userByEmail("compliance@lsre.example");
    const hannah = await contactByName("Hannah Becker");
    const file = (name: string) => new File([Buffer.from("test")], name, { type: "application/pdf" });
    const passport = await uploadDocument(alex, { ownerType: "contact", ownerId: hannah.id, docType: "passport", file: file("passport.pdf") });
    const deed = await uploadDocument(alex, { ownerType: "contact", ownerId: hannah.id, docType: "title_deed", file: file("deed.pdf") });
    const reach = (user: typeof alex) => (type: string, ownerId: string, mode: "read" | "write") => canReachOwner(user, type, ownerId, mode);

    expect((await readDocument(alex, passport, reach(alex))).fileName).toBe("passport.pdf");
    expect((await readDocument(compliance, passport, reach(compliance))).fileName).toBe("passport.pdf");
    expect(await errorCode(readDocument(noura, passport, reach(noura)))).toBe("not_found");
    expect((await readDocument(noura, deed, reach(noura))).fileName).toBe("deed.pdf");

    await db.deleteFrom("documents").where("id", "in", [passport, deed]).execute();
  });
});
