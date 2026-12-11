/**
 * Daily housekeeping. Run once a day (for example 02:00 Dubai time) from cron or a scheduler:
 *   npm run job:daily
 *
 * - returns stale leads to the team pool
 * - expires listings whose Form A or advertising permit has expired
 * - releases off-plan unit holds that ran out
 * - marks scheduled payments that are now due
 * - takes listings off the portal feeds when they no longer qualify
 */
import { getDb } from "@/lib/db";
import { todayInDubai } from "@/lib/format";
import { reclaimStaleLeads } from "@/lib/services/leads";
import { expireListings } from "@/lib/services/listings";
import { unpublishInvalid } from "@/lib/services/portals";
import { releaseExpiredHolds } from "@/lib/services/projects";

async function main() {
  const db = getDb();
  const started = Date.now();
  const leads = await reclaimStaleLeads();
  const listings = await expireListings();
  const holds = await releaseExpiredHolds();
  const unpublished = await unpublishInvalid();
  const due = await db
    .updateTable("dealPayments")
    .set({ status: "due" })
    .where("status", "=", "scheduled")
    .where("dueDate", "<=", todayInDubai())
    .executeTakeFirst();
  console.log(
    JSON.stringify({
      job: "daily",
      day: todayInDubai(),
      leadsReturnedToPool: leads,
      listingsExpired: listings,
      unitHoldsReleased: holds,
      portalListingsUnpublished: unpublished,
      paymentsNowDue: Number(due.numUpdatedRows),
      ms: Date.now() - started,
    }),
  );
  await db.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
