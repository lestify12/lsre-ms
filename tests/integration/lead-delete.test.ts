import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { createLead, deleteLead } from "@/lib/services/leads";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

describe("deleting a lead", () => {
  it("only admins delete; tasks go and the contact goes when nothing else uses it", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const leadId = await createLead(alex, {
      newContact: { kind: "individual", fullName: "Spam Caller Delete", primaryPhone: "+971500009901" },
      leadType: "secondary_buyer",
      source: "whatsapp",
      propertyTypes: [],
      communityIds: [],
    });
    const { contactId } = await db.selectFrom("leads").select("contactId").where("id", "=", leadId).executeTakeFirstOrThrow();
    await db.insertInto("activities").values({ leadId, contactId, userId: alex.id, type: "call", subject: "Called" }).execute();

    expect(await errorCode(deleteLead(alex, leadId))).toBe("forbidden");
    await deleteLead(admin, leadId);
    expect(await db.selectFrom("leads").select("id").where("id", "=", leadId).executeTakeFirst()).toBeUndefined();
    expect(await db.selectFrom("activities").select("id").where("leadId", "=", leadId).execute()).toHaveLength(0);
    expect(await db.selectFrom("contacts").select("id").where("id", "=", contactId).executeTakeFirst()).toBeUndefined();
    expect(await errorCode(deleteLead(admin, leadId))).toBe("not_found");
  });

  it("keeps a contact that has another lead", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const alex = await userByEmail("agent.alex@lsre.example");
    const first = await createLead(alex, {
      newContact: { kind: "individual", fullName: "Two Leads Delete", primaryPhone: "+971500009902" },
      leadType: "secondary_buyer",
      source: "whatsapp",
      propertyTypes: [],
      communityIds: [],
    });
    const { contactId } = await db.selectFrom("leads").select("contactId").where("id", "=", first).executeTakeFirstOrThrow();
    const second = await createLead(alex, { contactId, leadType: "investor", source: "website", propertyTypes: [], communityIds: [] });
    await deleteLead(admin, second);
    expect(await db.selectFrom("contacts").select("id").where("id", "=", contactId).executeTakeFirst()).toBeTruthy();
    expect(await db.selectFrom("leads").select("id").where("id", "=", first).executeTakeFirst()).toBeTruthy();
  });

  it("refuses a lead that has a deal", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const withDeal = await db.selectFrom("deals").select("leadId").where("leadId", "is not", null).executeTakeFirst();
    if (!withDeal?.leadId) return;
    expect(await errorCode(deleteLead(admin, withDeal.leadId))).toBe("lead_has_deal");
  });
});
