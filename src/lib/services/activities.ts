import "server-only";
import type { ActivityType } from "../db-types";
import { getDb, withActor } from "../db";
import type { CurrentUser } from "../auth/permissions";

export type ActivityTarget = { contactId?: string; leadId?: string; dealId?: string; listingId?: string };

export async function listActivities(target: ActivityTarget, limit = 50) {
  let q = getDb()
    .selectFrom("activities")
    .innerJoin("users", "users.id", "activities.userId")
    .select([
      "activities.id",
      "activities.type",
      "activities.subject",
      "activities.body",
      "activities.dueAt",
      "activities.completedAt",
      "activities.createdAt",
      "users.fullName as userName",
    ]);
  if (target.contactId) q = q.where("activities.contactId", "=", target.contactId);
  if (target.leadId) q = q.where("activities.leadId", "=", target.leadId);
  if (target.dealId) q = q.where("activities.dealId", "=", target.dealId);
  if (target.listingId) q = q.where("activities.listingId", "=", target.listingId);
  return q.orderBy("activities.createdAt", "desc").limit(limit).execute();
}

/** Logs an activity. Activity on a lead also refreshes its "last activity" time (which keeps it out of the pool). */
export async function logActivity(
  user: CurrentUser,
  input: ActivityTarget & { type: ActivityType; subject?: string; body?: string; dueAt?: string },
) {
  return withActor(user, async (trx) => {
    let contactId = input.contactId ?? null;
    if (input.leadId) {
      const lead = await trx
        .updateTable("leads")
        .set({ lastActivityAt: new Date() })
        .where("id", "=", input.leadId)
        .returning("contactId")
        .executeTakeFirst();
      contactId ??= lead?.contactId ?? null;
    }
    const row = await trx
      .insertInto("activities")
      .values({
        type: input.type,
        contactId,
        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        listingId: input.listingId ?? null,
        userId: user.id,
        subject: input.subject ?? null,
        body: input.body ?? null,
        dueAt: input.dueAt ? dubaiDateTime(input.dueAt) : null,
        completedAt: input.type === "task" ? null : new Date(),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return row.id;
  });
}

export async function completeActivity(user: CurrentUser, activityId: string) {
  await getDb()
    .updateTable("activities")
    .set({ completedAt: new Date() })
    .where("id", "=", activityId)
    .where("userId", "=", user.id)
    .where("completedAt", "is", null)
    .execute();
}

/** An overdue task moved to today: due at the next full hour (Dubai), at the latest 21:00. */
export async function moveActivityToToday(user: CurrentUser, activityId: string, now = new Date()) {
  const dubai = new Date(now.getTime() + 4 * 3_600_000);
  const hour = Math.min(dubai.getUTCHours() + 1, 21);
  const day = dubai.toISOString().slice(0, 10);
  await getDb()
    .updateTable("activities")
    .set({ dueAt: dubaiDateTime(`${day}T${String(hour).padStart(2, "0")}:00`) })
    .where("id", "=", activityId)
    .where("userId", "=", user.id)
    .where("completedAt", "is", null)
    .execute();
}

/** A date-time from a form. Without a zone (datetime-local fields) it is Dubai time (UTC+4, no daylight saving). */
export function dubaiDateTime(value: string): Date {
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(value);
  if (hasZone) return new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00+04:00`);
  const withSeconds = /T\d{2}:\d{2}$/.test(value) ? `${value}:00` : value;
  return new Date(`${withSeconds}+04:00`);
}

/** Listings a viewing can be at (active ones), for the "Viewing at" picker. Those with a map pin are marked. */
export async function viewingListingOptions(): Promise<{ value: string; label: string }[]> {
  const rows = await getDb()
    .selectFrom("listings")
    .select(["id", "reference", "titleEn", "latitude"])
    .where("status", "not in", ["withdrawn", "expired", "sold"])
    .orderBy("reference")
    .limit(2000)
    .execute();
  return rows.map((r) => ({ value: r.id, label: `${r.reference}${r.titleEn ? ` · ${r.titleEn}` : ""}${r.latitude !== null ? " 📍" : ""}` }));
}
