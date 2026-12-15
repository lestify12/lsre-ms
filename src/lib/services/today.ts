import "server-only";
import { sql } from "kysely";
import { getDb } from "../db";
import type { CurrentUser } from "../auth/permissions";
import { OPEN_LEAD_STATUSES } from "../domain/lead-routing";
import { addDays, todayInDubai } from "../format";

/** A lead needs a follow-up when nobody has logged anything on it for this long. */
export const FOLLOW_UP_AFTER_HOURS = 48;

/**
 * The agent's day on one screen (the phone app's start page): tasks and viewings due by the end of today,
 * leads never contacted, and leads waiting for a follow-up.
 */
export async function agentToday(user: CurrentUser) {
  const db = getDb();
  const tomorrow = addDays(todayInDubai(), 1);
  const [tasks, leads] = await Promise.all([
    db
      .selectFrom("activities")
      .leftJoin("contacts", "contacts.id", "activities.contactId")
      .select([
        "activities.id",
        "activities.type",
        "activities.subject",
        "activities.dueAt",
        "activities.leadId",
        "activities.dealId",
        "activities.contactId",
        "contacts.fullName as contactName",
        "contacts.primaryPhone",
        "contacts.whatsappPhone",
      ])
      .where("activities.userId", "=", user.id)
      .where("activities.completedAt", "is", null)
      .where("activities.dueAt", "<", sql<Date>`(${tomorrow}::date)::timestamp at time zone 'Asia/Dubai'`)
      .orderBy("activities.dueAt")
      .limit(50)
      .execute(),
    db
      .selectFrom("leads")
      .innerJoin("contacts", "contacts.id", "leads.contactId")
      .select([
        "leads.id",
        "leads.leadType",
        "leads.status",
        "leads.source",
        "leads.budgetMax",
        "leads.enquiry",
        "leads.assignedAt",
        "leads.lastActivityAt",
        "contacts.fullName",
        "contacts.primaryPhone",
        "contacts.whatsappPhone",
      ])
      .where("leads.ownerUserId", "=", user.id)
      .where("leads.status", "in", OPEN_LEAD_STATUSES)
      .where((eb) =>
        eb.or([
          eb("leads.lastActivityAt", "is", null),
          eb("leads.lastActivityAt", "<", sql<Date>`now() - make_interval(hours => ${FOLLOW_UP_AFTER_HOURS})`),
        ]),
      )
      // Never contacted first, newest first; then the longest-waiting follow-ups.
      .orderBy(sql`leads.last_activity_at is null`, "desc")
      .orderBy(sql`case when leads.last_activity_at is null then -extract(epoch from coalesce(leads.assigned_at, leads.created_at)) else extract(epoch from leads.last_activity_at) end`)
      .limit(50)
      .execute(),
  ]);
  return {
    /** When the lists were read, so the page can show "x hours ago" without reading the clock while rendering. */
    asOf: Date.now(),
    tasks,
    newLeads: leads.filter((l) => !l.lastActivityAt),
    followUps: leads.filter((l) => l.lastActivityAt),
  };
}

/** Digits of a phone number for tel: and wa.me links, or null when it is too short to dial. */
export function dialDigits(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/\D/g, "") ?? "";
  return digits.length >= 7 ? digits : null;
}
