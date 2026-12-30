/**
 * Error codes shown to users. Each code has a translated message in src/i18n (errors.*).
 */
export const ERROR_CODES = [
  "unexpected",
  "unauthorized",
  "forbidden",
  "not_found",
  "invalid_input",
  "invalid_reference",
  "duplicate",
  "possible_duplicate",
  "email_taken",
  "brn_taken",
  "agent_requires_brn",
  "buyer_required",
  "expired_id",
  "commission_required",
  "unit_has_live_deal",
  "lead_has_deal",
  "unit_not_available",
  "listing_needs_form_a_and_permit",
  "form_a_expired",
  "permit_expired",
  "agent_brn_expired",
  "invalid_stage_transition",
  "exit_reason_required",
  "offplan_money_to_escrow",
  "plan_must_total_100",
  "splits_must_total_100",
  "approval_not_self",
  "approval_pending",
  "approval_decided",
  "splits_in_payout",
  "split_not_payable",
  "payout_not_approved",
  "export_not_approved",
  "export_already_downloaded",
  "import_empty",
  "listing_not_active",
  "listing_needs_photos",
  "portal_needs_deal",
  "sensitive_not_shared",
  "portal_link_invalid",
  "file_too_large",
  "file_required",
  "upload_failed",
  "encrypted_file_too_large",
  "conversation_closed",
  "marketing_not_editable",
  "marketing_invalid_transition",
  "possible_duplicate_lead",
  "lead_already_converted",
  "lead_not_qualified",
  "lead_needs_contact_detail",
  "schedule_in_past",
  "post_not_approved",
  "post_needs_content",
  "budget_total_below_daily",
  "decision_comment_required",
  "summary_failed",
  "summary_unavailable",
  "phones_not_set_up",
  "phones_google",
  "developer_in_use",
  "project_in_use",
  "document_retained",
  "document_in_use",
  "leave_no_record",
  "leave_no_working_days",
  "leave_overlap",
  "leave_no_balance",
  "leave_not_pending",
  "payroll_closed",
  "payroll_not_started",
  "file_type_not_allowed",
  "signature_consent_required",
  "signature_invalid",
  "asset_not_available",
  "asset_not_assigned",
  "letter_not_pending",
  "signature_not_saved",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** A business-rule failure with a user-facing code. */
export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "DomainError";
  }
}

const SQLSTATE_CODES: Record<string, ErrorCode> = {
  LS001: "buyer_required",
  LS003: "expired_id",
  LS004: "commission_required",
  "22P02": "invalid_input",
  "23503": "invalid_reference",
};

const CONSTRAINT_CODES: Record<string, ErrorCode> = {
  listing_active_requires_form_a_and_permit: "listing_needs_form_a_and_permit",
  deal_secondary_stage_valid: "invalid_stage_transition",
  deal_offplan_stage_valid: "invalid_stage_transition",
  deal_exit_requires_reason: "exit_reason_required",
  offplan_money_goes_to_escrow: "offplan_money_to_escrow",
  agent_requires_brn: "agent_requires_brn",
  approval_not_self: "approval_not_self",
  deals_one_live_per_unit: "unit_has_live_deal",
  users_email_key: "email_taken",
  users_brn_key: "brn_taken",
};

type PgError = { code?: string; constraint?: string; message?: string };

/** Converts a DomainError or a PostgreSQL error into a user-facing code. Returns null for anything else. */
export function toErrorCode(err: unknown): { code: ErrorCode; detail?: string } | null {
  if (err instanceof DomainError) return { code: err.code, detail: err.detail };
  const pgErr = err as PgError;
  if (!pgErr || typeof pgErr.code !== "string") return null;
  if (pgErr.constraint && CONSTRAINT_CODES[pgErr.constraint]) {
    return { code: CONSTRAINT_CODES[pgErr.constraint] };
  }
  if (SQLSTATE_CODES[pgErr.code]) return { code: SQLSTATE_CODES[pgErr.code] };
  if (pgErr.code === "23505") return { code: "duplicate" };
  if (pgErr.code === "23514") return { code: "invalid_input" };
  return null;
}
