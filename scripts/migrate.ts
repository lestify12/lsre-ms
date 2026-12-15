/**
 * Applies db/migrations/*.sql in name order, once each.
 * Each migration file manages its own transaction (BEGIN ... COMMIT).
 * Usage: DATABASE_URL=... npm run db:migrate
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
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
