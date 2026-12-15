import "server-only";
import { sql } from "kysely";
import { audit, getDb, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { requestApproval, type ApprovalContext } from "./approvals";

/**
 * Agent payouts (SPEC 3.7). A split becomes payable once the company has received the commission.
 * Finance groups payable splits into a batch; management approves the batch; finance records the payment.
 */

export type PayoutBatchStatus = "pending_approval" | "approved" | "rejected" | "paid";

function canSeePayouts(user: CurrentUser) {
  return can(user, "managePayouts") || can(user, "approvePayouts");
}

const beneficiaryName = sql<string>`coalesce(u.full_name, cb.name, rc.full_name, 'Company')`;

/** Splits that can go into a new batch: payable, not company, not already batched. */
export async function listPayableSplits(user: CurrentUser) {
  if (!canSeePayouts(user)) throw new DomainError("forbidden");
  return getDb()
    .selectFrom("commissionSplits as s")
    .innerJoin("commissions as c", "c.id", "s.commissionId")
    .innerJoin("deals as d", "d.id", "c.dealId")
    .leftJoin("users as u", "u.id", "s.userId")
    .leftJoin("coBrokerAgencies as cb", "cb.id", "s.coBrokerId")
    .leftJoin("contacts as rc", "rc.id", "s.referrerContactId")
    .select([
      "s.id",
      "s.beneficiary",
      "s.sharePct",
      "s.amount",
      "s.userId",
      "d.id as dealId",
      "d.reference as dealReference",
      "c.receivedOn",
      beneficiaryName.as("beneficiaryName"),
    ])
    .where("s.payoutStatus", "=", "payable")
    .where("s.payoutBatchId", "is", null)
    .where("s.beneficiary", "<>", "company")
    .orderBy(beneficiaryName)
    .orderBy("c.receivedOn")
    .execute();
}

export async function createPayoutBatch(user: CurrentUser, input: { periodLabel: string; splitIds: string[]; note?: string }) {
  if (!can(user, "managePayouts")) throw new DomainError("forbidden");
  if (input.splitIds.length === 0) throw new DomainError("invalid_input", "splitIds");
  return withActor(user, async (trx) => {
    const splits = await trx
      .selectFrom("commissionSplits")
      .select(["id", "amount", "payoutStatus", "payoutBatchId", "beneficiary"])
      .where("id", "in", input.splitIds)
      .forUpdate()
      .execute();
    if (splits.length !== new Set(input.splitIds).size) throw new DomainError("invalid_reference");
    if (splits.some((s) => s.payoutStatus !== "payable" || s.payoutBatchId || s.beneficiary === "company")) {
      throw new DomainError("split_not_payable");
    }
    const batch = await trx
      .insertInto("payoutBatches")
      .values({ periodLabel: input.periodLabel, createdBy: user.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await trx.updateTable("commissionSplits").set({ payoutBatchId: batch.id }).where("id", "in", input.splitIds).execute();
    const total = splits.reduce((sum, s) => sum + Number(s.amount), 0);
    const approvalId = await requestApproval(trx, user, {
      kind: "payout_batch",
      entityType: "payout_batch",
      entityId: batch.id,
      payload: {
        summary: `${input.periodLabel} · ${splits.length} · AED ${total.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
        link: `/payouts/${batch.id}`,
        total: total.toFixed(2),
        lines: splits.length,
      },
      note: input.note ?? null,
    });
    await trx.updateTable("payoutBatches").set({ approvalId }).where("id", "=", batch.id).execute();
    await audit(trx, user, "insert", "payout_batch", batch.id, { new: { periodLabel: input.periodLabel, splitIds: input.splitIds, total } });
    return batch.id;
  });
}

/** Approved: the batch's splits can be paid. Rejected or withdrawn: they go back to the payable list. */
export async function applyPayoutBatchDecision(ctx: ApprovalContext) {
  if (ctx.approved) {
    await ctx.trx.updateTable("commissionSplits").set({ payoutStatus: "approved" }).where("payoutBatchId", "=", ctx.entityId).execute();
  } else {
    await ctx.trx.updateTable("commissionSplits").set({ payoutBatchId: null }).where("payoutBatchId", "=", ctx.entityId).execute();
  }
}

export async function markBatchPaid(user: CurrentUser, batchId: string, input: { paymentReference?: string }) {
  if (!can(user, "managePayouts")) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    const batch = await trx
      .selectFrom("payoutBatches")
      .leftJoin("approvals", "approvals.id", "payoutBatches.approvalId")
      .select(["payoutBatches.id", "payoutBatches.paidAt", "approvals.status as approvalStatus"])
      .where("payoutBatches.id", "=", batchId)
      .forUpdate("payoutBatches")
      .executeTakeFirst();
    if (!batch) throw new DomainError("not_found");
    if (batch.paidAt) throw new DomainError("approval_decided");
    if (batch.approvalStatus !== "approved") throw new DomainError("payout_not_approved");
    await trx
      .updateTable("payoutBatches")
      .set({ paidAt: sql`now()`, paidBy: user.id, paymentReference: input.paymentReference ?? null })
      .where("id", "=", batchId)
      .execute();
    await trx.updateTable("commissionSplits").set({ payoutStatus: "paid" }).where("payoutBatchId", "=", batchId).execute();
    await audit(trx, user, "update", "payout_batch", batchId, { new: { paid: true, paymentReference: input.paymentReference } });
  });
}

function batchStatus(b: { paidAt: Date | null; approvalStatus: string | null }): PayoutBatchStatus {
  if (b.paidAt) return "paid";
  if (b.approvalStatus === "approved") return "approved";
  if (b.approvalStatus === "pending") return "pending_approval";
  return "rejected";
}

const batchTotal = sql<string>`(select coalesce(sum(s.amount), 0) from commission_splits s where s.payout_batch_id = payout_batches.id)`;
const batchLines = sql<string>`(select count(*) from commission_splits s where s.payout_batch_id = payout_batches.id)`;

export async function listPayoutBatches(user: CurrentUser) {
  if (!canSeePayouts(user)) throw new DomainError("forbidden");
  const rows = await getDb()
    .selectFrom("payoutBatches")
    .leftJoin("approvals", "approvals.id", "payoutBatches.approvalId")
    .leftJoin("users as creator", "creator.id", "payoutBatches.createdBy")
    .select([
      "payoutBatches.id",
      "payoutBatches.periodLabel",
      "payoutBatches.createdAt",
      "payoutBatches.paidAt",
      "payoutBatches.paymentReference",
      "approvals.status as approvalStatus",
      "approvals.id as approvalId",
      "creator.fullName as createdByName",
      batchTotal.as("total"),
      batchLines.as("lines"),
    ])
    .orderBy("payoutBatches.createdAt", "desc")
    .limit(100)
    .execute();
  return rows.map((r) => ({ ...r, status: batchStatus(r) }));
}

export async function getPayoutBatch(user: CurrentUser, batchId: string) {
  if (!canSeePayouts(user)) throw new DomainError("forbidden");
  const db = getDb();
  const batch = await db
    .selectFrom("payoutBatches")
    .leftJoin("approvals", "approvals.id", "payoutBatches.approvalId")
    .leftJoin("users as creator", "creator.id", "payoutBatches.createdBy")
    .leftJoin("users as approver", "approver.id", "approvals.approverId")
    .leftJoin("users as payer", "payer.id", "payoutBatches.paidBy")
    .select([
      "payoutBatches.id",
      "payoutBatches.periodLabel",
      "payoutBatches.createdAt",
      "payoutBatches.paidAt",
      "payoutBatches.paymentReference",
      "approvals.id as approvalId",
      "approvals.status as approvalStatus",
      "approvals.decidedAt",
      "approvals.decisionNote",
      "creator.fullName as createdByName",
      "approver.fullName as approverName",
      "payer.fullName as paidByName",
    ])
    .where("payoutBatches.id", "=", batchId)
    .executeTakeFirst();
  if (!batch) return null;
  // Rejected batches no longer hold their splits; show what was proposed from the audit trail is not needed here.
  const lines = await db
    .selectFrom("commissionSplits as s")
    .innerJoin("commissions as c", "c.id", "s.commissionId")
    .innerJoin("deals as d", "d.id", "c.dealId")
    .leftJoin("users as u", "u.id", "s.userId")
    .leftJoin("coBrokerAgencies as cb", "cb.id", "s.coBrokerId")
    .leftJoin("contacts as rc", "rc.id", "s.referrerContactId")
    .select([
      "s.id",
      "s.beneficiary",
      "s.sharePct",
      "s.amount",
      "s.payoutStatus",
      "d.id as dealId",
      "d.reference as dealReference",
      "u.brn",
      beneficiaryName.as("beneficiaryName"),
    ])
    .where("s.payoutBatchId", "=", batchId)
    .orderBy(beneficiaryName)
    .orderBy("d.reference")
    .execute();
  return { ...batch, status: batchStatus(batch), lines };
}

/** Totals per person for paying the batch. */
export function totalsByBeneficiary(lines: { beneficiaryName: string; amount: string }[]) {
  const map = new Map<string, number>();
  for (const l of lines) map.set(l.beneficiaryName, (map.get(l.beneficiaryName) ?? 0) + Number(l.amount));
  return [...map.entries()].map(([name, total]) => ({ name, total: total.toFixed(2) }));
}

/** An agent's own payable, batched and paid amounts. */
export async function myPayoutSummary(userId: string) {
  return getDb()
    .selectFrom("commissionSplits")
    .select(["payoutStatus", sql<string>`sum(amount)`.as("total")])
    .where("userId", "=", userId)
    .groupBy("payoutStatus")
    .execute();
}
