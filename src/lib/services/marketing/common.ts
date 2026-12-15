import "server-only";
import { sql, type Expression, type SqlBool } from "kysely";
import type { Json, SocialPlatform } from "../../db-types";
import { getDb, type Trx } from "../../db";
import { canReachSocialRecord, socialScope, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";

export type MarketingEntity = "conversation" | "lead" | "post" | "campaign" | "approval" | "integration";

export const SOCIAL_PLATFORMS = ["instagram", "facebook", "whatsapp"] as const satisfies readonly SocialPlatform[];

/** Adds a row to the Marketing Center activity feed (its audit trail). `actor` is null for platform events. */
export async function logActivity(
  trx: Trx,
  actor: { id: string } | null,
  entityType: MarketingEntity,
  entityId: string,
  action: string,
  details: Record<string, unknown> = {},
) {
  await trx
    .insertInto("marketingActivities")
    .values({ entityType, entityId, action, details: JSON.stringify(details) as unknown as Json, actorId: actor?.id ?? null })
    .execute();
}

/**
 * SQL condition limiting conversations or marketing leads to what `user` can reach (see socialScope).
 * `column` is the qualified assignee column, e.g. "socialConversations.assignedUserId".
 */
export function socialScopeWhere(user: CurrentUser, column: string): Expression<SqlBool> {
  const col = sql.ref(column);
  switch (socialScope(user)) {
    case "all":
      return sql<SqlBool>`true`;
    case "none":
      return sql<SqlBool>`false`;
    case "own":
      return sql<SqlBool>`${col} = ${user.id}`;
    case "own_unassigned":
      return sql<SqlBool>`(${col} is null or ${col} = ${user.id})`;
    case "team_unassigned":
      return sql<SqlBool>`(${col} is null or ${col} = ${user.id} or ${col} in (select id from users where team_id = ${user.teamId}))`;
  }
}

/** Throws unless `user` can work a record assigned to `assigneeId`. */
export async function assertReach(user: CurrentUser, assigneeId: string | null) {
  let teamId: string | null = null;
  if (assigneeId) {
    const row = await getDb().selectFrom("users").select("teamId").where("id", "=", assigneeId).executeTakeFirst();
    teamId = row?.teamId ?? null;
  }
  if (!canReachSocialRecord(user, assigneeId, teamId)) throw new DomainError("forbidden");
}

/** People who can be given conversations and marketing leads, limited to whom `user` may assign to. */
export async function assignableUsers(user: CurrentUser) {
  let q = getDb()
    .selectFrom("users")
    .select(["id", "fullName", "role", "teamId"])
    .where("isActive", "=", true)
    .where("role", "in", ["agent", "sales_manager", "marketing_agent", "marketing_manager"])
    .orderBy("fullName");
  const scope = socialScope(user);
  if (scope === "team_unassigned") q = q.where((eb) => eb.or([eb("teamId", "=", user.teamId), eb("id", "=", user.id)]));
  else if (scope !== "all") q = q.where("id", "=", user.id);
  return q.execute();
}

/** Checks that `assigneeId` is someone `user` may assign to. */
export async function assertAssignable(trx: Trx, user: CurrentUser, assigneeId: string) {
  const target = await trx
    .selectFrom("users")
    .select(["id", "role", "teamId", "fullName"])
    .where("id", "=", assigneeId)
    .where("isActive", "=", true)
    .executeTakeFirst();
  if (!target || !["agent", "sales_manager", "marketing_agent", "marketing_manager"].includes(target.role)) throw new DomainError("invalid_reference");
  const scope = socialScope(user);
  if (scope === "all") return target;
  if (target.id === user.id) return target;
  if (scope === "team_unassigned" && user.teamId && target.teamId === user.teamId) return target;
  throw new DomainError("forbidden");
}

export async function marketingSettings() {
  return getDb().selectFrom("marketingSettings").selectAll().where("id", "=", 1).executeTakeFirstOrThrow();
}

// ---- Internal notes and tags (shared by the inbox and leads) ----

export type NoteEntity = "conversation" | "lead";

export async function listNotes(entityType: NoteEntity, entityId: string) {
  return getDb()
    .selectFrom("internalNotes")
    .innerJoin("users", "users.id", "internalNotes.createdBy")
    .select(["internalNotes.id", "internalNotes.body", "internalNotes.createdAt", "internalNotes.createdBy", "users.fullName as authorName"])
    .where("internalNotes.entityType", "=", entityType)
    .where("internalNotes.entityId", "=", entityId)
    .where("internalNotes.deletedAt", "is", null)
    .orderBy("internalNotes.createdAt", "desc")
    .execute();
}

export async function insertNote(trx: Trx, user: CurrentUser, entityType: NoteEntity, entityId: string, body: string) {
  const row = await trx.insertInto("internalNotes").values({ entityType, entityId, body, createdBy: user.id }).returning("id").executeTakeFirstOrThrow();
  await logActivity(trx, user, entityType, entityId, "note_added", { noteId: row.id });
}

/** Soft-deletes a note; only its author (or a manager who can see everything) may. */
export async function removeNote(trx: Trx, user: CurrentUser, noteId: string) {
  const note = await trx.selectFrom("internalNotes").selectAll().where("id", "=", noteId).where("deletedAt", "is", null).executeTakeFirst();
  if (!note) throw new DomainError("not_found");
  if (note.createdBy !== user.id && socialScope(user) !== "all") throw new DomainError("forbidden");
  await trx.updateTable("internalNotes").set({ deletedAt: sql`now()`, updatedBy: user.id }).where("id", "=", noteId).execute();
  await logActivity(trx, user, note.entityType as NoteEntity, note.entityId, "note_removed", { noteId });
  return note;
}

export async function listTags() {
  return getDb().selectFrom("marketingTags").select(["id", "name"]).where("deletedAt", "is", null).orderBy("name").execute();
}

export async function tagsFor(entityType: NoteEntity, entityIds: string[]) {
  if (entityIds.length === 0) return [];
  return getDb()
    .selectFrom("marketingTagLinks")
    .innerJoin("marketingTags", "marketingTags.id", "marketingTagLinks.tagId")
    .select(["marketingTagLinks.entityId", "marketingTags.id", "marketingTags.name"])
    .where("marketingTagLinks.entityType", "=", entityType)
    .where("marketingTagLinks.entityId", "in", entityIds)
    .where("marketingTags.deletedAt", "is", null)
    .orderBy("marketingTags.name")
    .execute();
}

/** Adds a tag by name (creating it if new). */
export async function addTag(trx: Trx, user: CurrentUser, entityType: NoteEntity, entityId: string, name: string) {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!clean) throw new DomainError("invalid_input");
  let tag = await trx
    .selectFrom("marketingTags")
    .select("id")
    .where(sql<SqlBool>`lower(name) = lower(${clean})`)
    .where("deletedAt", "is", null)
    .executeTakeFirst();
  tag ??= await trx.insertInto("marketingTags").values({ name: clean, createdBy: user.id }).returning("id").executeTakeFirstOrThrow();
  await trx
    .insertInto("marketingTagLinks")
    .values({ tagId: tag.id, entityType, entityId, createdBy: user.id })
    .onConflict((oc) => oc.doNothing())
    .execute();
  await logActivity(trx, user, entityType, entityId, "tag_added", { tag: clean });
}

export async function removeTag(trx: Trx, user: CurrentUser, entityType: NoteEntity, entityId: string, tagId: string) {
  const tag = await trx.selectFrom("marketingTags").select("name").where("id", "=", tagId).executeTakeFirst();
  await trx
    .deleteFrom("marketingTagLinks")
    .where("tagId", "=", tagId)
    .where("entityType", "=", entityType)
    .where("entityId", "=", entityId)
    .execute();
  await logActivity(trx, user, entityType, entityId, "tag_removed", { tag: tag?.name });
}

export async function activityFor(entityType: MarketingEntity, entityId: string, limit = 50) {
  return getDb()
    .selectFrom("marketingActivities")
    .leftJoin("users", "users.id", "marketingActivities.actorId")
    .select([
      "marketingActivities.id",
      "marketingActivities.action",
      "marketingActivities.details",
      "marketingActivities.createdAt",
      "users.fullName as actorName",
    ])
    .where("marketingActivities.entityType", "=", entityType)
    .where("marketingActivities.entityId", "=", entityId)
    .orderBy("marketingActivities.createdAt", "desc")
    .limit(limit)
    .execute();
}

/** Digits only, for comparing phone numbers. */
export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? "").replace(/\D/g, "");
}

/** Hashtags from free text ("#dubai, marina  #offplan") as a clean, de-duplicated list without "#". */
export function parseHashtags(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(/[\s,]+/)) {
    const tag = part.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
    if (tag && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag);
  }
  return out.slice(0, 30);
}

/** Everyone a conversation or lead can be handed to (for people transferring their own work). */
export async function handoverTargets() {
  return getDb()
    .selectFrom("users")
    .select(["id", "fullName", "role", "teamId"])
    .where("isActive", "=", true)
    .where("role", "in", ["agent", "sales_manager", "marketing_agent", "marketing_manager"])
    .orderBy("fullName")
    .execute();
}
