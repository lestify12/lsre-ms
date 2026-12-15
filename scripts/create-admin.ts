/**
 * Creates the first administrator on a new server, so someone can sign in and add everyone else in
 * Admin → Users. The person signs in with single sign-on using this exact work email.
 *
 *   npm run admin:create -- it@ourcompany.ae "Full Name"
 *   docker compose run --rm migrate node --import tsx scripts/create-admin.ts it@ourcompany.ae "Full Name"
 *
 * Refuses an email that already belongs to a user (change roles in Admin → Users instead).
 */
import pg from "pg";
import { pgConfig } from "../src/lib/db/pg-config";

async function main() {
  const [email, ...nameParts] = process.argv.slice(2);
  const fullName = nameParts.join(" ").trim();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !fullName) {
    console.error('Usage: npm run admin:create -- <work email> "<full name>"');
    process.exit(2);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new pg.Client(pgConfig(url));
  await client.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query("SELECT role, is_active FROM users WHERE email = $1", [email.toLowerCase()]);
    if (existing.rowCount) {
      const row = existing.rows[0] as { role: string; is_active: boolean };
      console.error(`${email} already exists (role ${row.role}, ${row.is_active ? "active" : "inactive"}). Nothing changed.`);
      await client.query("ROLLBACK");
      process.exit(1);
    }
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO users (email, full_name, role) VALUES ($1, $2, 'admin') RETURNING id",
      [email.toLowerCase(), fullName],
    );
    await client.query(
      "INSERT INTO audit_log (user_id, action, entity_type, entity_id, new_values) VALUES (NULL, 'insert', 'user', $1, $2)",
      [rows[0].id, JSON.stringify({ email: email.toLowerCase(), fullName, role: "admin", via: "scripts/create-admin.ts" })],
    );
    await client.query("COMMIT");
    console.log(`Created administrator ${fullName} <${email.toLowerCase()}>. Sign in with single sign-on using that email.`);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
