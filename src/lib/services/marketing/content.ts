import "server-only";
import { sql } from "kysely";
import type { PostStatus } from "../../db-types";
import { audit, getDb, withActor, type Trx } from "../../db";
import { can, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";
import { getObject, putObject } from "../../storage";
import { providers } from "../../marketing/providers";
import { activityFor, logActivity, parseHashtags } from "./common";
import { approvalsForItem, requestMarketingApproval } from "./approvals";

/**
 * Content planner and post composer. Posts move draft → pending approval → approved → scheduled → published.
 * Publishing goes through the publishing provider; with the mock provider a post is marked published
 * locally ("simulated") and nothing is posted to Instagram or Facebook.
 */

export const POST_STATUSES = ["draft", "pending_approval", "approved", "scheduled", "published", "rejected", "failed"] as const satisfies readonly PostStatus[];
export const POST_PLATFORMS = ["instagram", "facebook"] as const;
export type PostPlatform = (typeof POST_PLATFORMS)[number];

const EDITABLE: PostStatus[] = ["draft", "rejected", "failed", "approved", "scheduled"];
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Who may open the planner: content creators and the people who approve content. */
export function canViewContent(user: CurrentUser) {
  return can(user, "manageMarketingContent") || can(user, "approveMarketingPosts") || can(user, "approveMarketingCampaigns");
}

function assertCanView(user: CurrentUser) {
  if (!canViewContent(user)) throw new DomainError("forbidden");
}

function assertCanEdit(user: CurrentUser, createdBy: string) {
  if (!can(user, "manageMarketingContent")) throw new DomainError("forbidden");
  if (createdBy !== user.id && !can(user, "manageAllMarketingContent")) throw new DomainError("forbidden");
}

export type PostInput = {
  title: string;
  caption: string;
  hashtags?: string;
  platforms: PostPlatform[];
  campaignId?: string;
  /** Wanted publishing time (ISO). Kept on drafts; required to schedule. */
  scheduledAt?: string;
  placeholders?: string[];
  images?: File[];
};

function postValues(input: PostInput) {
  if (input.platforms.length === 0) throw new DomainError("invalid_input", "platforms");
  if (input.caption.length > 2200) throw new DomainError("invalid_input", "caption");
  return {
    title: input.title.trim(),
    caption: input.caption.trim(),
    hashtags: parseHashtags(input.hashtags),
    platforms: input.platforms,
    campaignId: input.campaignId ?? null,
    scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
  };
}

async function storeMedia(trx: Trx, user: CurrentUser, postId: string, input: Pick<PostInput, "placeholders" | "images">) {
  const existing = await trx.selectFrom("postMedia").select((eb) => eb.fn.max("sortOrder").as("max")).where("postId", "=", postId).executeTakeFirst();
  let order = Number(existing?.max ?? -1) + 1;
  for (const image of input.images ?? []) {
    if (!IMAGE_TYPES.includes(image.type)) throw new DomainError("invalid_input", "image_type");
    if (image.size > MAX_IMAGE_BYTES) throw new DomainError("file_too_large");
    const key = await putObject(Buffer.from(await image.arrayBuffer()), { encrypt: false });
    await trx
      .insertInto("postMedia")
      .values({ postId, kind: "image", storageKey: key, mimeType: image.type, description: image.name.slice(0, 200), sortOrder: order++, createdBy: user.id })
      .execute();
  }
  for (const text of input.placeholders ?? []) {
    const description = text.trim();
    if (!description) continue;
    await trx.insertInto("postMedia").values({ postId, kind: "placeholder", description: description.slice(0, 300), sortOrder: order++, createdBy: user.id }).execute();
  }
}

export async function createPost(user: CurrentUser, input: PostInput & { submit?: boolean; note?: string }): Promise<string> {
  if (!can(user, "manageMarketingContent")) throw new DomainError("forbidden");
  const values = postValues(input);
  return withActor(user, async (trx) => {
    const row = await trx.insertInto("marketingPosts").values({ ...values, createdBy: user.id }).returning("id").executeTakeFirstOrThrow();
    await storeMedia(trx, user, row.id, input);
    await logActivity(trx, user, "post", row.id, "created", { platforms: values.platforms });
    await audit(trx, user, "insert", "marketing_post", row.id, { new: { title: values.title } });
    if (input.submit) await submitInTrx(trx, user, row.id, input.note);
    return row.id;
  });
}

async function loadPost(trx: Trx, id: string) {
  const post = await trx.selectFrom("marketingPosts").selectAll().where("id", "=", id).where("deletedAt", "is", null).forUpdate().executeTakeFirst();
  if (!post) throw new DomainError("not_found");
  return post;
}

/**
 * Edits a post. Changing an approved or scheduled post sends it back to draft (it needs approval again)
 * and cancels its schedule.
 */
export async function updatePost(user: CurrentUser, id: string, input: PostInput) {
  const values = postValues(input);
  await withActor(user, async (trx) => {
    const post = await loadPost(trx, id);
    assertCanEdit(user, post.createdBy);
    if (!EDITABLE.includes(post.status)) throw new DomainError("marketing_not_editable");
    const reapprove = post.status === "approved" || post.status === "scheduled";
    await trx
      .updateTable("marketingPosts")
      .set({ ...values, status: post.status === "rejected" || post.status === "failed" || reapprove ? "draft" : post.status, failureReason: null, approvedBy: reapprove ? null : post.approvedBy, approvedAt: reapprove ? null : post.approvedAt, updatedBy: user.id })
      .where("id", "=", id)
      .execute();
    if (reapprove) await trx.updateTable("contentSchedules").set({ status: "cancelled" }).where("postId", "=", id).where("status", "=", "scheduled").execute();
    await storeMedia(trx, user, id, input);
    await logActivity(trx, user, "post", id, reapprove ? "edited_needs_approval" : "updated");
  });
}

export async function removePostMedia(user: CurrentUser, mediaId: string) {
  await withActor(user, async (trx) => {
    const media = await trx.selectFrom("postMedia").select(["postId", "kind", "description"]).where("id", "=", mediaId).executeTakeFirst();
    if (!media) throw new DomainError("not_found");
    const post = await loadPost(trx, media.postId);
    assertCanEdit(user, post.createdBy);
    if (!["draft", "rejected", "failed"].includes(post.status)) throw new DomainError("marketing_not_editable");
    await trx.deleteFrom("postMedia").where("id", "=", mediaId).execute();
    await logActivity(trx, user, "post", media.postId, "media_removed", { kind: media.kind });
  });
}

export async function duplicatePost(user: CurrentUser, id: string): Promise<string> {
  if (!can(user, "manageMarketingContent")) throw new DomainError("forbidden");
  return withActor(user, async (trx) => {
    const post = await loadPost(trx, id);
    const copy = await trx
      .insertInto("marketingPosts")
      .values({
        title: `${post.title} (copy)`.slice(0, 200),
        caption: post.caption,
        hashtags: post.hashtags,
        platforms: post.platforms,
        campaignId: post.campaignId,
        createdBy: user.id,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const media = await trx.selectFrom("postMedia").selectAll().where("postId", "=", id).orderBy("sortOrder").execute();
    for (const m of media) {
      await trx
        .insertInto("postMedia")
        .values({ postId: copy.id, kind: m.kind, storageKey: m.storageKey, mimeType: m.mimeType, description: m.description, sortOrder: m.sortOrder, createdBy: user.id })
        .execute();
    }
    await logActivity(trx, user, "post", copy.id, "duplicated", { from: id });
    return copy.id;
  });
}

export async function deletePost(user: CurrentUser, id: string) {
  await withActor(user, async (trx) => {
    const post = await loadPost(trx, id);
    assertCanEdit(user, post.createdBy);
    if (!["draft", "rejected", "failed"].includes(post.status)) throw new DomainError("marketing_not_editable");
    await trx.updateTable("marketingPosts").set({ deletedAt: sql`now()`, updatedBy: user.id }).where("id", "=", id).execute();
    await logActivity(trx, user, "post", id, "deleted");
    await audit(trx, user, "delete", "marketing_post", id, { old: { title: post.title, status: post.status } });
  });
}

async function submitInTrx(trx: Trx, user: CurrentUser, id: string, note?: string) {
  const post = await loadPost(trx, id);
  assertCanEdit(user, post.createdBy);
  if (!["draft", "rejected", "failed"].includes(post.status)) throw new DomainError("marketing_invalid_transition");
  if (!post.caption.trim() && (await trx.selectFrom("postMedia").select("id").where("postId", "=", id).executeTakeFirst()) === undefined) {
    throw new DomainError("post_needs_content");
  }
  await trx.updateTable("marketingPosts").set({ status: "pending_approval", updatedBy: user.id }).where("id", "=", id).execute();
  await requestMarketingApproval(trx, user, { kind: "post", postId: id, summary: post.title, note: note ?? null });
  await logActivity(trx, user, "post", id, "submitted");
}

export async function submitPost(user: CurrentUser, id: string, note?: string) {
  await withActor(user, (trx) => submitInTrx(trx, user, id, note));
}

/** Schedules an approved post (or moves the time of a scheduled one). One schedule row per platform. */
export async function schedulePost(user: CurrentUser, id: string, at: string, now = new Date()) {
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) throw new DomainError("invalid_input");
  if (when.getTime() <= now.getTime()) throw new DomainError("schedule_in_past");
  await withActor(user, async (trx) => {
    const post = await loadPost(trx, id);
    assertCanEdit(user, post.createdBy);
    if (post.status !== "approved" && post.status !== "scheduled") throw new DomainError("post_not_approved");
    await trx.updateTable("marketingPosts").set({ status: "scheduled", scheduledAt: when, updatedBy: user.id }).where("id", "=", id).execute();
    for (const platform of post.platforms as PostPlatform[]) {
      await trx
        .insertInto("contentSchedules")
        .values({ postId: id, platform, scheduledAt: when })
        .onConflict((oc) => oc.columns(["postId", "platform"]).doUpdateSet({ scheduledAt: when, status: "scheduled", error: null, attemptedAt: null }))
        .execute();
    }
    await logActivity(trx, user, "post", id, post.status === "scheduled" ? "rescheduled" : "scheduled", { at: when.toISOString() });
  });
}

export async function unschedulePost(user: CurrentUser, id: string) {
  await withActor(user, async (trx) => {
    const post = await loadPost(trx, id);
    assertCanEdit(user, post.createdBy);
    if (post.status !== "scheduled") throw new DomainError("marketing_invalid_transition");
    await trx.updateTable("marketingPosts").set({ status: "approved", updatedBy: user.id }).where("id", "=", id).execute();
    await trx.updateTable("contentSchedules").set({ status: "cancelled" }).where("postId", "=", id).where("status", "=", "scheduled").execute();
    await logActivity(trx, user, "post", id, "unscheduled");
  });
}

/** Publishes one post through the publishing provider (simulated with the mock). */
async function publishInTrx(trx: Trx, actor: CurrentUser | null, postId: string) {
  const post = await loadPost(trx, postId);
  const mediaCount = Number(
    (await trx.selectFrom("postMedia").select((eb) => eb.fn.countAll<string>().as("n")).where("postId", "=", postId).where("kind", "=", "image").executeTakeFirstOrThrow()).n,
  );
  const errors: string[] = [];
  let simulated = true;
  const done = new Set(
    (await trx.selectFrom("contentSchedules").select("platform").where("postId", "=", postId).where("status", "=", "published").execute()).map((r) => r.platform),
  );
  for (const platform of post.platforms as ("instagram" | "facebook")[]) {
    // A retry after a partial failure must not post twice to the platform that already worked.
    if (done.has(platform)) continue;
    const result = await providers().publishing(platform).publishPost({ caption: post.caption, hashtags: post.hashtags, mediaCount });
    await trx
      .insertInto("contentSchedules")
      .values({
        postId,
        platform,
        scheduledAt: post.scheduledAt ?? new Date(),
        status: result.ok ? "published" : "failed",
        simulated: result.ok ? result.simulated : true,
        externalPostId: result.ok ? result.externalPostId : null,
        error: result.ok ? null : result.error,
        attemptedAt: new Date(),
      })
      .onConflict((oc) =>
        oc.columns(["postId", "platform"]).doUpdateSet({
          status: result.ok ? "published" : "failed",
          simulated: result.ok ? result.simulated : true,
          externalPostId: result.ok ? result.externalPostId : null,
          error: result.ok ? null : result.error,
          attemptedAt: new Date(),
        }),
      )
      .execute();
    if (!result.ok) errors.push(`${platform}: ${result.error}`);
    else simulated &&= result.simulated;
  }
  await trx
    .updateTable("marketingPosts")
    .set(
      errors.length
        ? { status: "failed", failureReason: errors.join("; ") }
        : { status: "published", publishedAt: new Date(), failureReason: null },
    )
    .where("id", "=", postId)
    .execute();
  await logActivity(trx, actor, "post", postId, errors.length ? "publish_failed" : "published", { simulated, errors });
  return errors.length === 0;
}

/** "Publish now" for an approved or scheduled post, or a retry of an approved post that failed. */
export async function publishPostNow(user: CurrentUser, id: string): Promise<boolean> {
  return withActor(user, async (trx) => {
    const post = await loadPost(trx, id);
    assertCanEdit(user, post.createdBy);
    const retry = post.status === "failed" && post.approvedAt !== null;
    if (post.status !== "approved" && post.status !== "scheduled" && !retry) throw new DomainError("post_not_approved");
    return publishInTrx(trx, user, id);
  });
}

/** Scheduler job: publishes scheduled posts whose time has come. Returns how many were processed. */
export async function publishDuePosts(now = new Date()): Promise<number> {
  const due = await getDb()
    .selectFrom("marketingPosts")
    .select("id")
    .where("status", "=", "scheduled")
    .where("scheduledAt", "<=", now)
    .where("deletedAt", "is", null)
    .limit(50)
    .execute();
  for (const p of due) {
    await getDb().transaction().execute((trx) => publishInTrx(trx, null, p.id));
  }
  return due.length;
}

/** Posts with a date in [from, to) for the calendar. */
export async function listCalendarPosts(user: CurrentUser, from: Date, to: Date, filters: { status?: PostStatus; platform?: PostPlatform } = {}) {
  assertCanView(user);
  let q = getDb()
    .selectFrom("marketingPosts as p")
    .innerJoin("users as u", "u.id", "p.createdBy")
    .select(["p.id", "p.title", "p.status", "p.platforms", "p.scheduledAt", "p.publishedAt", "u.fullName as authorName"])
    .where("p.deletedAt", "is", null)
    .where(sql<boolean>`coalesce(p.published_at, p.scheduled_at) >= ${from} and coalesce(p.published_at, p.scheduled_at) < ${to}`)
    .orderBy(sql`coalesce(p.published_at, p.scheduled_at)`);
  if (filters.status) q = q.where("p.status", "=", filters.status);
  if (filters.platform) q = q.where(sql<boolean>`${filters.platform} = any(p.platforms)`);
  return q.execute();
}

/** Posts without a date yet, and posts waiting for a decision. */
export async function listUndatedPosts(user: CurrentUser) {
  assertCanView(user);
  return getDb()
    .selectFrom("marketingPosts as p")
    .innerJoin("users as u", "u.id", "p.createdBy")
    .select(["p.id", "p.title", "p.status", "p.platforms", "p.updatedAt", "u.fullName as authorName"])
    .where("p.deletedAt", "is", null)
    .where("p.scheduledAt", "is", null)
    .where("p.status", "not in", ["published"])
    .orderBy("p.updatedAt", "desc")
    .limit(50)
    .execute();
}

export async function getPost(user: CurrentUser, id: string) {
  assertCanView(user);
  const post = await getDb()
    .selectFrom("marketingPosts as p")
    .innerJoin("users as u", "u.id", "p.createdBy")
    .leftJoin("users as a", "a.id", "p.approvedBy")
    .leftJoin("marketingCampaigns as c", "c.id", "p.campaignId")
    .selectAll("p")
    .select(["u.fullName as authorName", "a.fullName as approverName", "c.name as campaignName"])
    .where("p.id", "=", id)
    .where("p.deletedAt", "is", null)
    .executeTakeFirst();
  if (!post) return null;
  const [media, schedules, approvals, activity] = await Promise.all([
    getDb().selectFrom("postMedia").select(["id", "kind", "description", "mimeType"]).where("postId", "=", id).orderBy("sortOrder").execute(),
    getDb().selectFrom("contentSchedules").selectAll().where("postId", "=", id).orderBy("platform").execute(),
    approvalsForItem({ postId: id }),
    activityFor("post", id, 40),
  ]);
  const canEdit = can(user, "manageMarketingContent") && (post.createdBy === user.id || can(user, "manageAllMarketingContent"));
  return { ...post, media, schedules, approvals, activity, canEdit };
}

/** An uploaded post image, for signed-in staff who can see content. */
export async function readPostImage(user: CurrentUser, mediaId: string) {
  if (!canViewContent(user)) return null;
  const media = await getDb().selectFrom("postMedia").select(["storageKey", "mimeType", "kind"]).where("id", "=", mediaId).executeTakeFirst();
  if (!media || media.kind !== "image" || !media.storageKey) return null;
  return { bytes: await getObject(media.storageKey, { encrypted: false }), mimeType: media.mimeType ?? "image/jpeg" };
}

/** Campaigns a post can be filed under. */
export async function campaignOptions() {
  return getDb()
    .selectFrom("marketingCampaigns")
    .select(["id", "name", "reference"])
    .where("deletedAt", "is", null)
    .where("status", "not in", ["completed", "rejected"])
    .orderBy("name")
    .execute();
}
