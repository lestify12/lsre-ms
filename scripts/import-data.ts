/**
 * Import existing contacts and listings from CSV (save the Excel sheet as "CSV UTF-8").
 *
 *   npm run import -- contacts contacts.csv --as admin@ourcompany.ae            # check only
 *   npm run import -- contacts contacts.csv --as admin@ourcompany.ae --commit   # check, then write
 *   npm run import -- listings listings.csv --as admin@ourcompany.ae --commit
 *
 * Import contacts before listings (a listing's seller must already be a contact). Columns are described in
 * docs/GO-LIVE.md, with templates in docs/import-templates/. Nothing is written unless every row is valid.
 */
import { readFile } from "node:fs/promises";
import { getDb } from "@/lib/db";
import { importCsv, type ImportKind } from "@/lib/services/data-import";

async function main() {
  const args = process.argv.slice(2);
  const kind = args[0] as ImportKind;
  const file = args[1];
  const asEmail = args[args.indexOf("--as") + 1];
  const commit = args.includes("--commit");
  if (!["contacts", "listings"].includes(kind) || !file || !args.includes("--as") || !asEmail) {
    console.error("Usage: npm run import -- <contacts|listings> <file.csv> --as <admin email> [--commit]");
    process.exit(2);
  }
  const actor = await getDb()
    .selectFrom("users")
    .select(["id", "email", "fullName", "role", "teamId", "brn", "brnExpiry"])
    .where("email", "=", asEmail.toLowerCase())
    .where("isActive", "=", true)
    .executeTakeFirst();
  if (!actor || actor.role !== "admin") {
    console.error(`${asEmail} is not an active admin user.`);
    process.exit(2);
  }
  const report = await importCsv(actor, kind, await readFile(file, "utf8"), commit);
  console.log(`${report.rows} rows: ${report.ready} ready, ${report.skipped.length} skipped, ${report.errors.length} with errors.`);
  for (const s of report.skipped) console.log(`  skipped row ${s.row}: ${s.message}`);
  for (const e of report.errors) console.log(`  ERROR row ${e.row}: ${e.message}`);
  if (report.committed) console.log(`Imported ${report.created} ${kind}.`);
  else if (report.errors.length) console.log("Nothing was written. Fix the rows above and run again.");
  else if (!commit) console.log("Check only: nothing was written. Run again with --commit to import.");
  await getDb().destroy();
  process.exit(report.errors.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
