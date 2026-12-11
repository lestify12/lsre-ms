"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { cancelApproval, decideApproval } from "@/lib/services/approvals";
import { requestContactExport } from "@/lib/services/exports";
import { createPayoutBatch, markBatchPaid } from "@/lib/services/payouts";
import { id, list, oneOf, optOneOf, optText, text } from "@/lib/validation";

export const decideApprovalAction = formAction(
  { schema: z.object({ approvalId: id(), decision: oneOf(["approved", "rejected"] as const), note: optText() }) },
  async (input, user) => {
    await decideApproval(user, input.approvalId, input.decision, input.note);
  },
);

export const cancelApprovalAction = formAction({ schema: z.object({ approvalId: id() }) }, async (input, user) => {
  await cancelApproval(user, input.approvalId);
});

export const requestExportAction = formAction(
  {
    permission: "requestExport",
    schema: z.object({ q: optText(), kind: optOneOf(["individual", "company"] as const), note: optText() }),
  },
  async (input, user) => {
    await requestContactExport(user, { q: input.q, kind: input.kind }, input.note);
    return { status: "success", notice: "pending_approval" };
  },
);

export const createPayoutBatchAction = formAction(
  { permission: "managePayouts", schema: z.object({ periodLabel: text(), splitIds: list(z.guid()), note: optText() }) },
  async (input, user) => {
    await createPayoutBatch(user, input);
    return { status: "success", notice: "pending_approval" };
  },
);

export const markBatchPaidAction = formAction(
  { permission: "managePayouts", schema: z.object({ batchId: id(), paymentReference: optText() }) },
  async (input, user) => {
    await markBatchPaid(user, input.batchId, input);
  },
);
