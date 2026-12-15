import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  listNotifications,
  markRead,
  notificationSettings,
  notify,
  openNotification,
  renderNotification,
  saveNotificationSettings,
  unreadCount,
} from "@/lib/notifications";
import { decideApproval, requestApproval } from "@/lib/services/approvals";
import { importCsv } from "@/lib/services/data-import";
import { createDeal } from "@/lib/services/deals";
import { assignLead } from "@/lib/services/leads";
import { notifyExpiringPermits, notifyOverduePayments, remindDueTasks } from "@/lib/services/notification-jobs";
import { addDays, todayInDubai } from "@/lib/format";
import { contactByName, errorCode, userByEmail } from "./helpers";

const db = getDb();
afterAll(() => db.destroy());

async function notificationsFor(userId: string, kind: string) {
  return db.selectFrom("notifications").selectAll().where("userId", "=", userId).where("kind", "=", kind as never).execute();
}

async function mailCount(to: string, purpose: string) {
  const r = await db
    .selectFrom("mailOutbox")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("toEmail", "=", to)
    .where("purpose", "=", purpose)
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

describe("notifications", () => {
  it("notifies once per event, follows each person's email setting, and skips inactive users", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const item = { userId: alex.id, kind: "approval_decided" as const, params: { summary: "Test", decision: "approved", by: "Omar" }, link: "/approvals", dedupeKey: "test:once" };
    expect(await db.transaction().execute((trx) => notify(trx, [item, item]))).toBe(1);
    expect(await db.transaction().execute((trx) => notify(trx, [item]))).toBe(0);
    // approval_decided is not emailed by default.
    expect(await mailCount(alex.email, "notify_approval_decided")).toBe(0);

    await saveNotificationSettings(alex.id, {
      locale: "ar",
      kinds: [{ kind: "approval_decided", email: true, push: false }],
    });
    await db.transaction().execute((trx) => notify(trx, [{ ...item, dedupeKey: "test:emailed" }]));
    const mail = await db
      .selectFrom("mailOutbox")
      .select(["subject", "bodyText"])
      .where("toEmail", "=", alex.email)
      .where("purpose", "=", "notify_approval_decided")
      .executeTakeFirstOrThrow();
    // Sent in the language the person chose.
    expect(mail.subject).toBe("تمت الموافقة: Test");
    expect(mail.bodyText).toContain("/ar/approvals");
    const settings = await notificationSettings(alex.id);
    expect(settings.locale).toBe("ar");
    expect(settings.kinds.find((k) => k.kind === "approval_decided")).toMatchObject({ email: true, push: false });
    await saveNotificationSettings(alex.id, { locale: "en", kinds: [{ kind: "approval_decided", email: false, push: true }] });

    const inactive = await db.insertInto("users").values({ email: "gone@lsre.example", fullName: "Gone", role: "agent", isActive: false }).returning("id").executeTakeFirstOrThrow();
    expect(await db.transaction().execute((trx) => notify(trx, [{ ...item, userId: inactive.id }]))).toBe(0);
  });

  it("only the owner can read or open a notification", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const noura = await userByEmail("agent.noura@lsre.example");
    await db.transaction().execute((trx) =>
      notify(trx, [{ userId: alex.id, kind: "task_due", params: { subject: "Call back", name: "X", time: new Date().toISOString() }, link: "/today", dedupeKey: "test:open" }]),
    );
    const mine = (await listNotifications(alex.id)).find((n) => n.params.subject === "Call back")!;
    expect(await openNotification(noura.id, mine.id)).toBeNull();
    expect((await listNotifications(alex.id)).find((n) => n.id === mine.id)?.readAt).toBeNull();
    expect(await openNotification(alex.id, mine.id)).toBe("/today");
    expect((await listNotifications(alex.id)).find((n) => n.id === mine.id)?.readAt).not.toBeNull();

    await markRead(noura.id, null);
    expect(await unreadCount(alex.id)).toBeGreaterThan(0);
    await markRead(alex.id, null);
    expect(await unreadCount(alex.id)).toBe(0);
  });

  it("tells an agent when a manager gives them a lead, but not when they take one themselves", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const noura = await userByEmail("agent.noura@lsre.example");
    const marina = await userByEmail("marina.manager@lsre.example");
    const contact = await db.insertInto("contacts").values({ kind: "individual", fullName: "Notify Lead Test", ownerUserId: alex.id, source: "bayut" }).returning("id").executeTakeFirstOrThrow();
    const lead = await db
      .insertInto("leads")
      .values({ contactId: contact.id, leadType: "secondary_buyer", source: "bayut", status: "new", ownerUserId: alex.id, teamId: alex.teamId, assignedAt: new Date(), propertyTypes: [], communityIds: [], enquiry: "2BR in Marina" })
      .returning("id")
      .executeTakeFirstOrThrow();
    await assignLead(marina, lead.id, noura.id);
    const got = (await notificationsFor(noura.id, "lead_assigned")).filter((n) => n.link === `/leads/${lead.id}`);
    expect(got).toHaveLength(1);
    const text = renderNotification("lead_assigned", got[0].params as never, "en");
    expect(text).toEqual({ title: "New lead: Notify Lead Test", body: "Bayut · 2BR in Marina" });
    expect(await notificationsFor(marina.id, "lead_assigned")).toHaveLength(0);
  });

  it("tells deciders about a request and the requester about the decision", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const marina = await userByEmail("marina.manager@lsre.example");
    const downtown = await userByEmail("downtown.manager@lsre.example");
    const ceo = await userByEmail("ceo@lsre.example");
    const hannah = await contactByName("Hannah Becker");
    const approvalId = await db.transaction().execute((trx) =>
      requestApproval(trx, alex, {
        kind: "high_risk_kyc",
        entityType: "contact",
        entityId: hannah.id,
        payload: { summary: "Hannah Becker · high risk", link: `/contacts/${hannah.id}`, teamId: alex.teamId },
      }),
    );
    const waiting = await db.selectFrom("notifications").select("userId").where("dedupeKey", "=", `approval:${approvalId}`).execute();
    const who = waiting.map((w) => w.userId);
    expect(who).toContain(ceo.id);
    expect(who).not.toContain(alex.id);
    // High-risk KYC is for management, not team managers.
    expect(who).not.toContain(marina.id);
    expect(who).not.toContain(downtown.id);
    // An approval email is queued for management (emailed by default).
    expect(await mailCount(ceo.email, "notify_approval_waiting")).toBeGreaterThan(0);

    await decideApproval(ceo, approvalId, "rejected", "Need source of funds");
    const decided = await db.selectFrom("notifications").selectAll().where("dedupeKey", "=", `approval:${approvalId}:decided`).execute();
    expect(decided.map((d) => d.userId)).toEqual([alex.id]);
    expect(renderNotification("approval_decided", decided[0].params as never, "en")).toEqual({
      title: "Rejected: Hannah Becker · high risk",
      body: "Omar Haddad: Need source of funds",
    });
  });

  it("reminds of tasks due soon, once, and of overdue payments and expiring permits", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const hannah = await contactByName("Hannah Becker");
    const now = new Date();
    const task = await db
      .insertInto("activities")
      .values({ type: "task", userId: alex.id, contactId: hannah.id, subject: "Send SPA draft", dueAt: new Date(now.getTime() + 10 * 60_000) })
      .returning("id")
      .executeTakeFirstOrThrow();
    const later = await db
      .insertInto("activities")
      .values({ type: "task", userId: alex.id, contactId: hannah.id, subject: "Tomorrow", dueAt: new Date(now.getTime() + 24 * 3_600_000) })
      .returning("id")
      .executeTakeFirstOrThrow();
    await remindDueTasks(now);
    await remindDueTasks(now);
    const reminders = await db.selectFrom("notifications").select("dedupeKey").where("userId", "=", alex.id).where("kind", "=", "task_due").execute();
    expect(reminders.filter((r) => r.dedupeKey.startsWith(`task:${task.id}:`))).toHaveLength(1);
    expect(reminders.filter((r) => r.dedupeKey.startsWith(`task:${later.id}:`))).toHaveLength(0);

    // An overdue payment on a deal Alex works on.
    const alexListing = await db.selectFrom("listings").select("id").where("status", "=", "active").where("listingAgentId", "=", alex.id).executeTakeFirstOrThrow();
    const dealId = await createDeal(alex, { type: "secondary", listingId: alexListing.id, buyerContactId: hannah.id });
    const deal = await db.selectFrom("deals").select(["id", "reference"]).where("id", "=", dealId).executeTakeFirstOrThrow();
    const today = todayInDubai();
    const payment = await db.insertInto("dealPayments").values({ dealId: deal.id, kind: "booking_payment", amountDue: "100000", dueDate: addDays(today, -3), status: "due" }).returning("id").executeTakeFirstOrThrow();
    await notifyOverduePayments(today);
    await notifyOverduePayments(today);
    const overdue = (await notificationsFor(alex.id, "payment_overdue")).filter((n) => n.dedupeKey.startsWith(`payment:${payment.id}`));
    expect(overdue).toHaveLength(1);
    expect(renderNotification("payment_overdue", overdue[0].params as never, "en").title).toBe(`Payment overdue on ${deal.reference}`);

    // A live listing whose permit runs out in 5 days.
    const listing = await db.selectFrom("listings").select(["id", "listingAgentId"]).where("status", "=", "active").executeTakeFirstOrThrow();
    await db.updateTable("listings").set({ permitExpiry: addDays(today, 5) }).where("id", "=", listing.id).execute();
    await notifyExpiringPermits(today);
    const permits = (await notificationsFor(listing.listingAgentId, "permit_expiring")).filter((n) => n.link === `/listings/${listing.id}`);
    expect(permits).toHaveLength(1);
  });
});

describe("data import", () => {
  const header = "full_name,kind,nationality,phone,email,source,owner_email,uae_resident";

  it("checks every row, skips contacts already in the system and writes nothing while any row is wrong", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const csv = [
      header,
      "Import One,individual,AE,+971 50 900 0001,import.one@example.com,referral,agent.alex@lsre.example,yes",
      "Hannah Again,individual,DE,+971 50 111 2233,,,,",
      "Bad Row,person,UAE,,,tiktok,nobody@lsre.example,",
      "Import One Copy,individual,,+971509000001,,,,",
    ].join("\n");
    const report = await importCsv(admin, "contacts", csv, true);
    expect(report.committed).toBe(false);
    expect(report.ready).toBe(1);
    expect(report.skipped.map((s) => s.row)).toEqual([3, 5]);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0].row).toBe(4);
    expect(report.errors[0].message).toContain("kind");
    expect(report.errors[0].message).toContain("nationality");
    expect(report.errors[0].message).toContain("owner_email");
    expect(await db.selectFrom("contacts").select("id").where("email", "=", "import.one@example.com").executeTakeFirst()).toBeUndefined();

    const fixed = [header, "Import One,individual,AE,+971 50 900 0001,import.one@example.com,referral,agent.alex@lsre.example,yes"].join("\n");
    const done = await importCsv(admin, "contacts", fixed, true);
    expect(done).toMatchObject({ committed: true, created: 1 });
    const alex = await userByEmail("agent.alex@lsre.example");
    const row = await db.selectFrom("contacts").select(["ownerUserId", "isUaeResident", "nationality"]).where("email", "=", "import.one@example.com").executeTakeFirstOrThrow();
    expect(row).toEqual({ ownerUserId: alex.id, isUaeResident: true, nationality: "AE" });
  });

  it("imports listings as drafts against existing sellers, and only admins can import", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const csv = [
      "seller_email,community,building,unit_number,property_type,bedrooms,size_sqft,asking_price,agent_email,exclusive,permit_expiry",
      'import.one@example.com,Dubai Marina,Import Tower,901,apartment,2,1250,"2,100,000",agent.alex@lsre.example,yes,2027-06-30',
      "nobody@example.com,Atlantis Moon,,1,castle,x,,-5,ceo@lsre.example,,31/12/2026",
    ].join("\n");
    const check = await importCsv(admin, "listings", csv, false);
    expect(check.ready).toBe(1);
    expect(check.errors).toHaveLength(1);
    for (const field of ["seller", "community", "property_type", "bedrooms", "asking_price", "agent_email", "permit_expiry"]) {
      expect(check.errors[0].message).toContain(field);
    }

    const ok = await importCsv(admin, "listings", csv.split("\n").slice(0, 2).join("\n"), true);
    expect(ok).toMatchObject({ committed: true, created: 1 });
    const listing = await db
      .selectFrom("listings")
      .innerJoin("properties", "properties.id", "listings.propertyId")
      .innerJoin("buildings", "buildings.id", "properties.buildingId")
      .select(["listings.status", "listings.askingPrice", "listings.permitExpiry", "properties.bedrooms"])
      .where("buildings.name", "=", "Import Tower")
      .executeTakeFirstOrThrow();
    expect(listing).toEqual({ status: "draft", askingPrice: "2100000.00", permitExpiry: "2027-06-30", bedrooms: 2 });

    // The same unit again is skipped, not duplicated.
    const again = await importCsv(admin, "listings", csv.split("\n").slice(0, 2).join("\n"), true);
    expect(again.skipped).toHaveLength(1);
    expect(again.created).toBe(0);

    const ceo = await userByEmail("ceo@lsre.example");
    expect(await errorCode(importCsv(ceo, "contacts", header, false))).toBe("forbidden");
  });
});
