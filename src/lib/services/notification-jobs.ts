import "server-only";
import { sql } from "kysely";
import { getDb } from "../db";
import { addDays, todayInDubai } from "../format";
import { notify, type NewNotification } from "../notifications";
import { feeRuleOr } from "./fee-rules";

/**
 * Notifications that come from time passing rather than from someone's action. Each runs from a job and can
 * run any number of times: dedupe keys make sure each event notifies once.
 */

/** Tasks due within the next REMINDER_MINUTES (or up to 10 minutes late, if a run was missed). Every few minutes. */
export const TASK_REMINDER_MINUTES = 15;

export async function remindDueTasks(now = new Date()): Promise<number> {
  const db = getDb();
  const tasks = await db
    .selectFrom("activities")
    .leftJoin("contacts", "contacts.id", "activities.contactId")
    .select(["activities.id", "activities.userId", "activities.subject", "activities.dueAt", "activities.leadId", "activities.dealId", "activities.contactId", "contacts.fullName"])
    .where("activities.completedAt", "is", null)
    .where("activities.dueAt", ">=", new Date(now.getTime() - 10 * 60_000))
    .where("activities.dueAt", "<=", new Date(now.getTime() + TASK_REMINDER_MINUTES * 60_000))
    .execute();
  const items: NewNotification[] = tasks.map((t) => ({
    userId: t.userId,
    kind: "task_due",
    params: { subject: t.subject ?? "", name: t.fullName ?? "", time: new Date(t.dueAt!).toISOString() },
    link: t.leadId ? `/leads/${t.leadId}` : t.dealId ? `/deals/${t.dealId}` : t.contactId ? `/contacts/${t.contactId}` : "/today",
    dedupeKey: `task:${t.id}:${new Date(t.dueAt!).toISOString()}`,
  }));
  return db.transaction().execute((trx) => notify(trx, items));
}

/** Client payments past their due date and not paid: tell the deal's agents once. Daily. */
export async function notifyOverduePayments(today = todayInDubai()): Promise<number> {
  const db = getDb();
  const rows = await db
    .selectFrom("dealPayments")
    .innerJoin("deals", "deals.id", "dealPayments.dealId")
    .innerJoin("dealAgents", "dealAgents.dealId", "deals.id")
    .leftJoin("contacts", "contacts.id", "dealPayments.payerContactId")
    .select([
      "dealPayments.id",
      "dealPayments.dueDate",
      sql<string>`(deal_payments.amount_due - deal_payments.amount_paid)::text`.as("outstanding"),
      "deals.id as dealId",
      "deals.reference",
      "dealAgents.userId",
      "contacts.fullName as payer",
    ])
    .where("dealPayments.status", "in", ["scheduled", "due", "partially_paid"])
    .where("dealPayments.dueDate", "<", today)
    .where("deals.stage", "not in", ["cancelled", "fallen_through", "closed"])
    .execute();
  const items: NewNotification[] = rows.map((r) => ({
    userId: r.userId,
    kind: "payment_overdue",
    params: { reference: r.reference, amount: r.outstanding, date: r.dueDate, payer: r.payer ?? "" },
    link: `/deals/${r.dealId}`,
    dedupeKey: `payment:${r.id}:${r.dueDate}`,
  }));
  return db.transaction().execute((trx) => notify(trx, items));
}

/** Client IDs expiring within the alert window (Admin → Fees & thresholds): tell the client's owner. Daily. */
export async function notifyExpiringIds(today = todayInDubai()): Promise<number> {
  const db = getDb();
  const days = await feeRuleOr("id_expiry_alert_days", 30);
  const rows = await db
    .selectFrom("contactIdentityDocuments as doc")
    .innerJoin("contacts", "contacts.id", "doc.contactId")
    .select(["doc.id", "doc.docType", "doc.expiryDate", "contacts.id as contactId", "contacts.fullName", "contacts.ownerUserId"])
    .where("doc.expiryDate", ">=", today)
    .where("doc.expiryDate", "<=", addDays(today, days))
    .where("contacts.ownerUserId", "is not", null)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("contactIdentityDocuments as newer")
            .select("newer.id")
            .whereRef("newer.contactId", "=", "doc.contactId")
            .whereRef("newer.docType", "=", "doc.docType")
            .whereRef("newer.expiryDate", ">", "doc.expiryDate"),
        ),
      ),
    )
    .execute();
  const items: NewNotification[] = rows.map((r) => ({
    userId: r.ownerUserId!,
    kind: "id_expiring",
    params: { name: r.fullName, docType: r.docType, date: r.expiryDate },
    link: `/contacts/${r.contactId}`,
    dedupeKey: `id:${r.id}:${r.expiryDate}`,
  }));
  return db.transaction().execute((trx) => notify(trx, items));
}

/** Days before a listing's permit or Form A runs out that its agent is told. */
export const PERMIT_ALERT_DAYS = 14;

/** Live listings whose advertising permit or Form A runs out soon: tell the listing agent. Daily. */
export async function notifyExpiringPermits(today = todayInDubai()): Promise<number> {
  const db = getDb();
  const limit = addDays(today, PERMIT_ALERT_DAYS);
  const rows = await db
    .selectFrom("listings")
    .select(["id", "reference", "listingAgentId", "permitExpiry", "sellerAgreementExpiry"])
    .where("status", "in", ["active", "under_offer"])
    .where((eb) =>
      eb.or([
        eb.and([eb("permitExpiry", ">=", today), eb("permitExpiry", "<=", limit)]),
        eb.and([eb("sellerAgreementExpiry", ">=", today), eb("sellerAgreementExpiry", "<=", limit)]),
      ]),
    )
    .execute();
  const items: NewNotification[] = [];
  for (const l of rows) {
    for (const [which, date] of [
      ["permit", l.permitExpiry],
      ["form_a", l.sellerAgreementExpiry],
    ] as const) {
      if (!date || date < today || date > limit) continue;
      items.push({
        userId: l.listingAgentId,
        kind: "permit_expiring",
        params: { reference: l.reference, which, date },
        link: `/listings/${l.id}`,
        dedupeKey: `listing:${l.id}:${which}:${date}`,
      });
    }
  }
  return db.transaction().execute((trx) => notify(trx, items));
}

/** Read notifications older than this are deleted by the daily job. */
export const NOTIFICATION_KEEP_DAYS = 90;

export async function purgeOldNotifications(): Promise<number> {
  const r = await getDb()
    .deleteFrom("notifications")
    .where("createdAt", "<", sql<Date>`now() - make_interval(days => ${NOTIFICATION_KEEP_DAYS})`)
    .where("pushPending", "=", false)
    .executeTakeFirst();
  return Number(r.numDeletedRows);
}
