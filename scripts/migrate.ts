/**
 * Applies db/migrations/*.sql in name order, once each.
 * Each migration file manages its own transaction (BEGIN ... COMMIT).
 * Usage: DATABASE_URL=... npm run db:migrate
 *
 * MIGRATION_DATABASE_URL, if set, is used instead of DATABASE_URL (on Supabase: the session pooler, while the
 * app uses the transaction pooler).
 *
 * --vercel (the Vercel build, `npm run vercel-build`): migrates production deployments only, before the new
 * version goes live; a failed migration fails the build and the running version stays. Preview deployments are
 * skipped, so an unmerged change never alters the live database, unless MIGRATE_PREVIEWS=true (set it only
 * where previews have their own database).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { pgConfig } from "../src/lib/db/pg-config";

async function main() {
  if (process.argv.includes("--vercel") && process.env.VERCEL_ENV !== "production" && process.env.MIGRATE_PREVIEWS !== "true") {
    console.log(`Skipping migrations for this ${process.env.VERCEL_ENV ?? "non-Vercel"} build (production only).`);
    return;
  }
  const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new pg.Client(pgConfig(url));
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const applied = new Set(
      (await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name),
    );
    const dir = path.join(process.cwd(), "db", "migrations");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      process.stdout.write(`Applying ${file} ... `);
      await client.query(await readFile(path.join(dir, file), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      console.log("done");
    }
    await lockOutDataApi(client);
    console.log("Migrations up to date.");
  } finally {
    await client.end();
  }
}

/**
 * Turns on row-level security, with no policies, for every table in the public schema. LSRE connects as the
 * tables' owner, which RLS doesn't apply to, so nothing changes for the app. On Supabase it stops the Data API
 * (the anon and authenticated roles) from reading or writing any table, even if the Data API is left on.
 * Runs after every migration, so new tables are covered too.
 */
async function lockOutDataApi(client: pg.Client) {
  const { rows } = await client.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity`,
  );
  for (const { name } of rows) {
    await client.query(`ALTER TABLE public.${client.escapeIdentifier(name)} ENABLE ROW LEVEL SECURITY`);
  }
  if (rows.length) console.log(`Row-level security turned on for ${rows.length} tables.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
