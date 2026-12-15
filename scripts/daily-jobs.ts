/**
 * Daily housekeeping. Run once a day (02:00 Dubai time) from cron or a scheduler (on Vercel: Vercel Cron calls
 * /api/cron/daily instead):
 *   npm run job:daily
 * What it does: see runDailyJobs in src/lib/jobs.ts.
 */
import { getDb } from "@/lib/db";
import { runDailyJobs } from "@/lib/jobs";

async function main() {
  console.log(JSON.stringify(await runDailyJobs()));
  await getDb().destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
