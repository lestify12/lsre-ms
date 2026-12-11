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
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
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
