import "server-only";
import { sql } from "kysely";
import { getDb, type Trx } from "../db";
import type { Database } from "../db/client";

/** Known settings in fee_rules. */
export type FeeRuleKey =
  | "vat_rate_pct"
  | "dld_transfer_fee_pct"
  | "secondary_buyer_commission_pct"
  | "form_f_deposit_pct"
  | "aml_cash_reporting_threshold_aed"
  | "aml_record_retention_years"
  | "lead_reclaim_days_new"
  | "lead_reclaim_days_active"
  | "id_expiry_alert_days";

/** Current value of a setting (on `onDate`, default today). */
export async function feeRule(key: FeeRuleKey, db: Database | Trx = getDb(), onDate?: string): Promise<number | null> {
  const row = await sql<{ value: string | null }>`select fee_rule(${key}, coalesce(${onDate ?? null}::date, current_date)) as value`.execute(db);
  const value = row.rows[0]?.value;
  return value === null || value === undefined ? null : Number(value);
}

export async function feeRuleOr(key: FeeRuleKey, fallback: number, db?: Database | Trx): Promise<number> {
  return (await feeRule(key, db)) ?? fallback;
}
