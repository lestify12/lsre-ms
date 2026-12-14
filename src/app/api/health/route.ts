import { connection, NextResponse } from "next/server";
import { sql } from "kysely";
import { getDb } from "@/lib/db";

/**
 * For the load balancer and uptime monitoring: 200 when the app can reach the database, 503 when it can't.
 * Says nothing about the data. `migration` is the newest database migration applied, to spot a missed one.
 */
export async function GET() {
  await connection();
  try {
    const { rows } = await sql<{ name: string | null }>`select max(name) as name from schema_migrations`.execute(getDb());
    return NextResponse.json({ status: "ok", migration: rows[0]?.name ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
