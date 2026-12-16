import "server-only";
import { sql } from "kysely";
import type { ApprovalKind, ApprovalStatus, Json } from "../db-types";
import { audit, getDb, withActor, type Trx } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { notify } from "../notifications";
import { applyCommissionDiscount, applySplitChange } from "./deals";
import { applyCrossTeamReassign } from "./leads";
import { applyPayoutBatchDecision } from "./payouts";

/**
 * Approval requests (SPEC 3.10). A request stores the proposed change in `payload`; nothing changes until
 * someone allowed to decide approves it, and then the change is applied in the same transaction.
 * Nobody decides on their own request (also enforced by the database).
 */

export type ApprovalPayload = {
  /** Short description shown in the approvals list, e.g. "D-000012 · split change". */
  summary: string;
  /** App path of the record, without locale, e.g. "/deals/<id>". */
  link?: string;
  /** Team of the record, so sales managers see their own team's requests. */
  teamId?: string | null;
  [key: string]: unknown;
};

/**
 * Kinds that are no longer requested. Old requests stay in the database but are hidden and can't be decided
 * (high_risk_kyc: KYC checks were removed from the CRM).
 */
type RetiredKind = "high_risk_kyc";
const RETIRED_KINDS: RetiredKind[] = ["high_risk_kyc"];
export type ActiveApprovalKind = Exclude<ApprovalKind, RetiredKind>;

const decidePermission: Record<ActiveApprovalKind, Parameters<typeof can>[1]> = {
  commission_discount: "approveDealChanges",
  split_change: "approveDealChanges",
  payout_batch: "approvePayouts",
  cross_team_reassign: "approveReassign",
  bulk_export: "approveExports",
};

/** Kinds a sales manager may decide, for records of their own team. */
const TEAM_KINDS: ApprovalKind[] = ["commission_discount", "split_change"];

export function canDecideKind(user: CurrentUser, kind: ApprovalKind, teamId: string | null | undefined): boolean {
  if (kind === "high_risk_kyc" || !can(user, decidePermission[kind])) return false;
  if (user.role !== "sales_manager") return true;
  return TEAM_KINDS.includes(kind) && !!user.teamId && teamId === user.teamId;
}

/** Records a pending request. Call inside the transaction that would otherwise have made the change. */
export async function requestApproval(
  trx: Trx,
  user: CurrentUser,
  input: { kind: ActiveApprovalKind; entityType: string; entityId: string; payload: ApprovalPayload; note?: string | null },
): Promise<string> {
  const open = await trx
    .selectFrom("approvals")
    .select("id")
    .where("kind", "=", input.kind)
    .where("entityType", "=", input.entityType)
    .where("entityId", "=", input.entityId)
    .where("status", "=", "pending")
    .executeTakeFirst();
  if (open) throw new DomainError("approval_pending");
  const row = await trx
    .insertInto("approvals")
    .values({
      kind: input.kind,
      entityType: input.entityType,
      entityId: input.entityId,
      requestedBy: user.id,
      requestNote: input.note ?? null,
      payload: JSON.stringify(input.payload) as unknown as Json,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await audit(trx, user, "insert", "approval", row.id, { new: { kind: input.kind, entityType: input.entityType, entityId: input.entityId } });
  // Tell everyone who could decide it (never the requester).
  const candidates = await trx
    .selectFrom("users")
    .select(["id", "email", "fullName", "role", "teamId", "brn", "brnExpiry"])
    .where("isActive", "=", true)
    .where("id", "<>", user.id)
    .execute();
  await notify(
    trx,
    candidates
      .filter((u) => canDecideKind(u, input.kind, input.payload.teamId))
      .map((u) => ({
        userId: u.id,
        kind: "approval_waiting" as const,
        params: { summary: input.payload.summary, by: user.fullName },
        link: "/approvals",
        dedupeKey: `approval:${row.id}`,
      })),
  );
  return row.id;
}

export type ApprovalView = "to_decide" | "mine" | "all";

export async function listApprovals(user: CurrentUser, filters: { view: ApprovalView; status?: ApprovalStatus }) {
  const status = filters.status ?? (filters.view === "all" ? undefined : "pending");
  let q = getDb()
    .selectFrom("approvals")
    .innerJoin("users as requester", "requester.id", "approvals.requestedBy")
    .leftJoin("users as approver", "approver.id", "approvals.approverId")
    .select([
      "approvals.id",
      "approvals.kind",
      "approvals.status",
      "approvals.entityType",
      "approvals.entityId",
      "approvals.payload",
      "approvals.requestNote",
      "approvals.decisionNote",
      "approvals.requestedAt",
      "approvals.decidedAt",
      "approvals.requestedBy",
      "requester.fullName as requesterName",
      "approver.fullName as approverName",
    ])
    .where("approvals.kind", "not in", RETIRED_KINDS)
    .$narrowType<{ kind: ActiveApprovalKind }>()
    .orderBy("approvals.requestedAt", "desc")
    .limit(200);
  if (status) q = q.where("approvals.status", "=", status);
  if (filters.view === "mine") q = q.where("approvals.requestedBy", "=", user.id);
  const rows = (await q.execute()).map((r) => ({ ...r, payload: r.payload as unknown as ApprovalPayload }));
  if (filters.view === "to_decide") {
    return rows.filter((r) => r.requestedBy !== user.id && canDecideKind(user, r.kind, r.payload.teamId));
  }
  if (filters.view === "all") {
    // Everyone sees their own requests; deciders see what they could decide.
    return rows.filter((r) => r.requestedBy === user.id || canDecideKind(user, r.kind, r.payload.teamId));
  }
  return rows;
}

/** Pending requests this user can decide (for the navigation badge and dashboard). */
export async function countToDecide(user: CurrentUser): Promise<number> {
  const kinds = (Object.keys(decidePermission) as ActiveApprovalKind[]).filter((k) => can(user, decidePermission[k]));
  if (kinds.length === 0) return 0;
  const rows = await getDb()
    .selectFrom("approvals")
    .select(["kind", "payload", "requestedBy"])
    .where("status", "=", "pending")
    .where("kind", "in", kinds)
    .where("requestedBy", "<>", user.id)
    .execute();
  return rows.filter((r) => canDecideKind(user, r.kind, (r.payload as unknown as ApprovalPayload | null)?.teamId)).length;
}

/** Pending requests for one record, to show "waiting for approval" next to it. */
export async function pendingApprovalsFor(entityType: string, entityIds: string[]) {
  if (entityIds.length === 0) return [];
  return getDb()
    .selectFrom("approvals")
    .innerJoin("users", "users.id", "approvals.requestedBy")
    .select(["approvals.id", "approvals.kind", "approvals.entityId", "approvals.requestedAt", "users.fullName as requesterName"])
    .where("approvals.entityType", "=", entityType)
    .where("approvals.entityId", "in", entityIds)
    .where("approvals.status", "=", "pending")
    .execute();
}

export async function decideApproval(user: CurrentUser, approvalId: string, decision: "approved" | "rejected", note?: string) {
  await withActor(user, async (trx) => {
    const approval = await trx.selectFrom("approvals").selectAll().where("id", "=", approvalId).forUpdate().executeTakeFirst();
    if (!approval) throw new DomainError("not_found");
    if (approval.status !== "pending") throw new DomainError("approval_decided");
    if (approval.requestedBy === user.id) throw new DomainError("approval_not_self");
    const payload = approval.payload as unknown as ApprovalPayload;
    if (!canDecideKind(user, approval.kind, payload.teamId)) throw new DomainError("forbidden");

    await trx
      .updateTable("approvals")
      .set({ status: decision, approverId: user.id, decisionNote: note ?? null, decidedAt: sql`now()` })
      .where("id", "=", approvalId)
      .execute();
    const requester = await trx
      .selectFrom("users")
      .select(["id", "email", "fullName", "role", "teamId", "brn", "brnExpiry"])
      .where("id", "=", approval.requestedBy)
      .executeTakeFirstOrThrow();
    const ctx = { trx, decider: user, requester, approvalId, entityId: approval.entityId, payload, approved: decision === "approved" };
    switch (approval.kind) {
      case "commission_discount":
        if (ctx.approved) await applyCommissionDiscount(ctx);
        break;
      case "split_change":
        if (ctx.approved) await applySplitChange(ctx);
        break;
      case "cross_team_reassign":
        if (ctx.approved) await applyCrossTeamReassign(ctx);
        break;
      case "payout_batch":
        await applyPayoutBatchDecision(ctx);
        break;
      case "bulk_export":
        // Nothing to apply: the requester can now download the export once.
        break;
    }
    await audit(trx, user, "update", "approval", approvalId, { old: { status: "pending" }, new: { status: decision, note } });
    await notify(trx, [
      {
        userId: approval.requestedBy,
        kind: "approval_decided",
        params: { summary: payload.summary, decision, by: user.fullName, note: note?.slice(0, 200) ?? "" },
        link: payload.link ?? "/approvals?view=mine",
        dedupeKey: `approval:${approvalId}:decided`,
      },
    ]);
  });
}

/** The requester withdraws a pending request. */
export async function cancelApproval(user: CurrentUser, approvalId: string) {
  await withActor(user, async (trx) => {
    const approval = await trx.selectFrom("approvals").selectAll().where("id", "=", approvalId).forUpdate().executeTakeFirst();
    if (!approval) throw new DomainError("not_found");
    if (approval.requestedBy !== user.id) throw new DomainError("forbidden");
    if (approval.status !== "pending") throw new DomainError("approval_decided");
    await trx.updateTable("approvals").set({ status: "cancelled" }).where("id", "=", approvalId).execute();
    const payload = approval.payload as unknown as ApprovalPayload;
    const ctx = { trx, decider: user, requester: user, approvalId, entityId: approval.entityId, payload, approved: false };
    if (approval.kind === "payout_batch") await applyPayoutBatchDecision(ctx);
    await audit(trx, user, "update", "approval", approvalId, { old: { status: "pending" }, new: { status: "cancelled" } });
  });
}

/** What a handler gets when a request is decided. */
export type ApprovalContext = {
  trx: Trx;
  decider: CurrentUser;
  requester: CurrentUser;
  approvalId: string;
  entityId: string;
  payload: ApprovalPayload;
  approved: boolean;
};
