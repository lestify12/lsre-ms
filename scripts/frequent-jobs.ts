/**
 * Runs every 5 minutes from cron or a scheduler (on Vercel: Vercel Cron calls /api/cron/frequent instead):
 *   npm run job:frequent
 * What it does: see runFrequentJobs in src/lib/jobs.ts.
 */
import { getDb } from "@/lib/db";
import { runFrequentJobs } from "@/lib/jobs";

async function main() {
  console.log(JSON.stringify(await runFrequentJobs()));
  await getDb().destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
