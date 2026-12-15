import "server-only";
import { sql } from "kysely";
import type { Json, MarketingApprovalKind, MarketingApprovalStatus } from "../../db-types";
import { audit, getDb, withActor, type Trx } from "../../db";
import { can, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";
import { notify } from "../../notifications";
import { logActivity } from "./common";

/**
 * Approval Center for posts, campaigns and ad budget changes.
 * An agent submits; a Marketing Manager (posts, when settings allow) or a Director/Admin reviews and
 * approves, rejects or asks for changes. Every step is kept in approval_history. Nobody decides their own request.
 */

export type MarketingDecision = "approved" | "rejected" | "changes_requested";

export function canDecideMarketing(user: CurrentUser, kind: MarketingApprovalKind, managersApprovePosts: boolean): boolean {
  if (kind === "post") {
    if (!can(user, "approveMarketingPosts")) return false;
    return user.role !== "marketing_manager" || managersApprovePosts;
  }
  return can(user, "approveMarketingCampaigns");
}

async function managersApprovePosts(trx: Trx | ReturnType<typeof getDb> = getDb()) {
  const row = await trx.selectFrom("marketingSettings").select("managersApprovePosts").where("id", "=", 1).executeTakeFirst();
  return row?.managersApprovePosts ?? true;
}

/** Records a request and tells everyone who could decide it. Call inside the submitting transaction. */
export async function requestMarketingApproval(
  trx: Trx,
  user: CurrentUser,
  input: { kind: MarketingApprovalKind; postId?: string; campaignId?: string; summary: string; payload?: Record<string, unknown>; note?: string | null },
): Promise<string> {
  const open = await trx
    .selectFrom("marketingApprovals")
    .select("id")
    .where("status", "=", "pending")
    .where("kind", "=", input.kind)
    .$if(Boolean(input.postId), (qb) => qb.where("postId", "=", input.postId!))
    .$if(Boolean(input.campaignId) && !input.postId, (qb) => qb.where("campaignId", "=", input.campaignId!))
    .executeTakeFirst();
  if (open) throw new DomainError("approval_pending");
  const row = await trx
    .insertInto("marketingApprovals")
    .values({
      kind: input.kind,
      postId: input.postId ?? null,
      campaignId: input.campaignId ?? null,
      summary: input.summary.slice(0, 200),
      payload: JSON.stringify(input.payload ?? {}) as unknown as Json,
      requestNote: input.note ?? null,
      requestedBy: user.id,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx.insertInto("approvalHistory").values({ approvalId: row.id, action: "submitted", actorId: user.id, comment: input.note ?? null }).execute();
  await logActivity(trx, user, "approval", row.id, "submitted", { kind: input.kind, summary: input.summary });
  await audit(trx, user, "insert", "marketing_approval", row.id, { new: { kind: input.kind, postId: input.postId, campaignId: input.campaignId } });
  const allowManagers = await managersApprovePosts(trx);
  const candidates = await trx
    .selectFrom("users")
    .select(["id", "email", "fullName", "role", "teamId", "brn", "brnExpiry"])
    .where("isActive", "=", true)
    .where("id", "<>", user.id)
    .execute();
  await notify(
    trx,
    candidates
      .filter((u) => canDecideMarketing(u, input.kind, allowManagers))
      .map((u) => ({
        userId: u.id,
        kind: "approval_waiting" as const,
        params: { summary: input.summary, by: user.fullName },
        link: "/marketing/approvals",
        dedupeKey: `marketing_approval:${row.id}`,
      })),
  );
  return row.id;
}

export type MarketingApprovalView = "to_decide" | "mine" | "all";

export async function listMarketingApprovals(user: CurrentUser, filters: { view: MarketingApprovalView; kind?: MarketingApprovalKind; status?: MarketingApprovalStatus }) {
  const allowManagers = await managersApprovePosts();
  let q = getDb()
    .selectFrom("marketingApprovals as ap")
    .innerJoin("users as r", "r.id", "ap.requestedBy")
    .leftJoin("users as d", "d.id", "ap.decidedBy")
    .leftJoin("marketingPosts as p", "p.id", "ap.postId")
    .leftJoin("marketingCampaigns as c", "c.id", "ap.campaignId")
    .select([
      "ap.id",
      "ap.kind",
      "ap.status",
      "ap.summary",
      "ap.payload",
      "ap.requestNote",
      "ap.decisionComment",
      "ap.requestedAt",
      "ap.decidedAt",
      "ap.requestedBy",
      "ap.postId",
      "ap.campaignId",
      "r.fullName as requesterName",
      "d.fullName as deciderName",
      "p.title as postTitle",
      "p.platforms as postPlatforms",
      "p.scheduledAt as postScheduledAt",
      "c.name as campaignName",
      "c.dailyBudget",
      "c.totalBudget",
    ])
    .orderBy("ap.requestedAt", "desc")
    .limit(200);
  const status = filters.status ?? (filters.view === "all" ? undefined : filters.view === "to_decide" ? "pending" : undefined);
  if (status) q = q.where("ap.status", "=", status);
  if (filters.kind) q = q.where("ap.kind", "=", filters.kind);
  if (filters.view === "mine") q = q.where("ap.requestedBy", "=", user.id);
  const rows = await q.execute();
  const canDecide = (kind: MarketingApprovalKind) => canDecideMarketing(user, kind, allowManagers);
  if (filters.view === "to_decide") return rows.filter((r) => r.requestedBy !== user.id && canDecide(r.kind));
  if (filters.view === "all") return rows.filter((r) => r.requestedBy === user.id || canDecide(r.kind) || can(user, "manageAllMarketingContent"));
  return rows;
}

export async function approvalHistoryFor(approvalIds: string[]) {
  if (approvalIds.length === 0) return [];
  return getDb()
    .selectFrom("approvalHistory as h")
    .innerJoin("users", "users.id", "h.actorId")
    .select(["h.id", "h.approvalId", "h.action", "h.comment", "h.createdAt", "users.fullName as actorName"])
    .where("h.approvalId", "in", approvalIds)
    .orderBy("h.createdAt")
    .execute();
}

/** Every request (and its steps) for one post or campaign, newest first. */
export async function approvalsForItem(item: { postId?: string; campaignId?: string }) {
  const rows = await getDb()
    .selectFrom("marketingApprovals as ap")
    .innerJoin("users as r", "r.id", "ap.requestedBy")
    .leftJoin("users as d", "d.id", "ap.decidedBy")
    .select(["ap.id", "ap.kind", "ap.status", "ap.summary", "ap.requestedBy", "ap.requestedAt", "ap.decidedAt", "ap.decisionComment", "r.fullName as requesterName", "d.fullName as deciderName"])
    .$if(Boolean(item.postId), (qb) => qb.where("ap.postId", "=", item.postId!))
    .$if(Boolean(item.campaignId), (qb) => qb.where("ap.campaignId", "=", item.campaignId!))
    .orderBy("ap.requestedAt", "desc")
    .execute();
  const history = await approvalHistoryFor(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, history: history.filter((h) => h.approvalId === r.id) }));
}

export async function countMarketingToDecide(user: CurrentUser): Promise<number> {
  if (!can(user, "approveMarketingPosts") && !can(user, "approveMarketingCampaigns")) return 0;
  const allowManagers = await managersApprovePosts();
  const kinds = (["post", "campaign", "budget_change"] as const).filter((k) => canDecideMarketing(user, k, allowManagers));
  if (kinds.length === 0) return 0;
  const row = await getDb()
    .selectFrom("marketingApprovals")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("status", "=", "pending")
    .where("kind", "in", kinds)
    .where("requestedBy", "<>", user.id)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function decideMarketingApproval(user: CurrentUser, approvalId: string, decision: MarketingDecision, comment?: string) {
  const note = comment?.trim() || null;
  if (decision !== "approved" && !note) throw new DomainError("decision_comment_required");
  await withActor(user, async (trx) => {
    const ap = await trx.selectFrom("marketingApprovals").selectAll().where("id", "=", approvalId).forUpdate().executeTakeFirst();
    if (!ap) throw new DomainError("not_found");
    if (ap.status !== "pending") throw new DomainError("approval_decided");
    if (ap.requestedBy === user.id) throw new DomainError("approval_not_self");
    if (!canDecideMarketing(user, ap.kind, await managersApprovePosts(trx))) throw new DomainError("forbidden");

    await trx
      .updateTable("marketingApprovals")
      .set({ status: decision, decidedBy: user.id, decisionComment: note, decidedAt: sql`now()` })
      .where("id", "=", approvalId)
      .execute();
    await trx.insertInto("approvalHistory").values({ approvalId, action: decision, actorId: user.id, comment: note }).execute();

    if (ap.kind === "post" && ap.postId) {
      const status = decision === "approved" ? "approved" : decision === "rejected" ? "rejected" : "draft";
      await trx
        .updateTable("marketingPosts")
        .set({ status, approvedBy: decision === "approved" ? user.id : null, approvedAt: decision === "approved" ? sql`now()` : null, updatedBy: user.id })
        .where("id", "=", ap.postId)
        .execute();
      await logActivity(trx, user, "post", ap.postId, decision, { comment: note });
    } else if (ap.kind === "campaign" && ap.campaignId) {
      const status = decision === "approved" ? "approved" : decision === "rejected" ? "rejected" : "draft";
      await trx
        .updateTable("marketingCampaigns")
        .set({ status, approvedBy: decision === "approved" ? user.id : null, approvedAt: decision === "approved" ? sql`now()` : null, updatedBy: user.id })
        .where("id", "=", ap.campaignId)
        .execute();
      await logActivity(trx, user, "campaign", ap.campaignId, decision, { comment: note });
    } else if (ap.kind === "budget_change" && ap.campaignId) {
      const payload = ap.payload as { new?: { dailyBudget: number; totalBudget: number } };
      if (decision === "approved" && payload.new) {
        await trx
          .updateTable("marketingCampaigns")
          .set({ dailyBudget: String(payload.new.dailyBudget), totalBudget: String(payload.new.totalBudget), updatedBy: user.id })
          .where("id", "=", ap.campaignId)
          .execute();
      }
      await logActivity(trx, user, "campaign", ap.campaignId, `budget_change_${decision}`, { comment: note, ...payload });
    }
    await logActivity(trx, user, "approval", approvalId, decision, { comment: note });
    await audit(trx, user, "update", "marketing_approval", approvalId, { old: { status: "pending" }, new: { status: decision, comment: note } });
    await notify(trx, [
      {
        userId: ap.requestedBy,
        kind: "approval_decided",
        params: { summary: ap.summary, decision: decision === "changes_requested" ? "rejected" : decision, by: user.fullName, note: note?.slice(0, 200) ?? "" },
        link: ap.postId ? `/marketing/posts/${ap.postId}` : ap.campaignId ? `/marketing/campaigns/${ap.campaignId}` : "/marketing/approvals?view=mine",
        dedupeKey: `marketing_approval:${approvalId}:decided`,
      },
    ]);
  });
}

/** The requester withdraws a pending request; the item goes back to draft. */
export async function cancelMarketingApproval(user: CurrentUser, approvalId: string) {
  await withActor(user, async (trx) => {
    const ap = await trx.selectFrom("marketingApprovals").selectAll().where("id", "=", approvalId).forUpdate().executeTakeFirst();
    if (!ap) throw new DomainError("not_found");
    if (ap.requestedBy !== user.id) throw new DomainError("forbidden");
    if (ap.status !== "pending") throw new DomainError("approval_decided");
    await trx.updateTable("marketingApprovals").set({ status: "cancelled", decidedAt: sql`now()` }).where("id", "=", approvalId).execute();
    await trx.insertInto("approvalHistory").values({ approvalId, action: "cancelled", actorId: user.id }).execute();
    if (ap.kind === "post" && ap.postId) {
      await trx.updateTable("marketingPosts").set({ status: "draft", updatedBy: user.id }).where("id", "=", ap.postId).where("status", "=", "pending_approval").execute();
      await logActivity(trx, user, "post", ap.postId, "withdrawn");
    }
    if (ap.kind === "campaign" && ap.campaignId) {
      await trx.updateTable("marketingCampaigns").set({ status: "draft", updatedBy: user.id }).where("id", "=", ap.campaignId).where("status", "=", "pending_approval").execute();
      await logActivity(trx, user, "campaign", ap.campaignId, "withdrawn");
    }
    await logActivity(trx, user, "approval", approvalId, "cancelled");
    await audit(trx, user, "update", "marketing_approval", approvalId, { old: { status: "pending" }, new: { status: "cancelled" } });
  });
}
