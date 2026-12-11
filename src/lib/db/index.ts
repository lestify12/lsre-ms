import "server-only";
import { sql, type Transaction } from "kysely";
import type { DB, Json } from "../db-types";
import { createDb, type Database } from "./client";

const globalForDb = globalThis as unknown as { lsreDb?: Database };

/** Shared connection pool (reused across hot reloads in development). */
export function getDb(): Database {
  return (globalForDb.lsreDb ??= createDb());
}

export type Trx = Transaction<DB>;
export type Actor = { id: string };

/**
 * Runs `fn` in a transaction attributed to `actor`.
 * Sets `app.user_id` so database triggers (deal stage history) record who made the change.
 */
export async function withActor<T>(actor: Actor, fn: (trx: Trx) => Promise<T>): Promise<T> {
  return getDb()
    .transaction()
    .execute(async (trx) => {
      await sql`select set_config('app.user_id', ${actor.id}, true)`.execute(trx);
      return fn(trx);
    });
}

type AuditAction = "insert" | "update" | "delete" | "view_sensitive" | "export" | "login";

/** Appends a row to audit_log. Values are stored as JSON snapshots. */
export async function audit(
  trx: Trx | Database,
  /** null for automated changes (inbound leads, daily jobs). */
  actor: Actor | null,
  action: AuditAction,
  entityType: string,
  entityId: string | null,
  values?: { old?: unknown; new?: unknown },
) {
  await trx
    .insertInto("auditLog")
    .values({
      userId: actor?.id ?? null,
      action,
      entityType,
      entityId,
      oldValues: values?.old === undefined ? null : (JSON.stringify(values.old) as unknown as Json),
      newValues: values?.new === undefined ? null : (JSON.stringify(values.new) as unknown as Json),
    })
    .execute();
}
