import { summarizePendingCalls } from "./services/call-ai";
import { purgeOldCalls } from "./services/calls";
import { purgeOldSms, summarizePendingThreads } from "./services/sms";
import { flagPendingCalls, reviewPendingChats } from "./services/guard";
import { purgeOldLocations } from "./services/location";
import "server-only";
import { getDb } from "./db";
import { todayInDubai } from "./format";
import { sendPendingMail } from "./mail";
import { deliverPendingPush } from "./notifications";
import { purgeExpiredPortalTokens } from "./services/client-portal";
import { reclaimStaleLeads } from "./services/leads";
import { expireListings } from "./services/listings";
import { publishDuePosts } from "./services/marketing/content";
import { purgeOldStaffCodes } from "./services/staff-login";
import { retryMetaLeads } from "./services/meta-leads";
import { purgeWebmailFailures } from "./webmail/login";
import { purgeWebsiteEnquiries } from "./services/website";
import {
  notifyExpiringIds,
  notifyExpiringPermits,
  notifyOverduePayments,
  purgeOldNotifications,
  remindDueTasks,
} from "./services/notification-jobs";
import { unpublishInvalid } from "./services/portals";
import { releaseExpiredHolds } from "./services/projects";
import { deleteObject, listOldObjects } from "./storage";

/**
 * The background jobs, run every 5 minutes and daily at 02:00 Dubai time: by the scripts (`npm run job:*`,
 * the Docker scheduler) or through /api/cron/<job> (Vercel Cron daily, Supabase pg_cron every 5 minutes). Each returns a summary for the logs.
 */

/**
 * - reminds people of tasks due in the next 15 minutes
 * - sends phone notifications and email that a request didn't get out (retries)
 * - publishes marketing posts whose scheduled time has come (simulated until Meta is connected)
 * - reads Meta lead ads leads that could not be read when Meta announced them
 * - writes the transcript and summary of recorded calls that don't have one yet (new, or failed before)
 */
export async function runFrequentJobs() {
  const started = Date.now();
  const taskReminders = await remindDueTasks();
  const push = await deliverPendingPush(200);
  const mail = await sendPendingMail(100);
  const postsPublished = await publishDuePosts();
  const metaLeads = await retryMetaLeads();
  const callSummaries = await summarizePendingCalls();
  const textSummaries = await summarizePendingThreads();
  const chatReviews = await reviewPendingChats();
  const callFlags = await flagPendingCalls();
  return {
    job: "frequent",
    at: new Date().toISOString(),
    taskReminders,
    pushSent: push.sent,
    pushFailed: push.failed,
    mailSent: mail.sent,
    mailFailed: mail.failed,
    postsPublished,
    metaLeads,
    callSummaries,
    textSummaries,
    chatReviews,
    callFlags,
    ms: Date.now() - started,
  };
}

/**
 * - returns stale leads to the team pool
 * - expires listings whose Form A or advertising permit has expired
 * - releases off-plan unit holds that ran out
 * - marks scheduled payments that are now due
 * - takes listings off the portal feeds when they no longer qualify
 * - retries queued email (portal invites and sign-in links) and drops expired portal links, sessions and old staff sign-in codes
 * - notifies agents of overdue client payments, expiring client IDs and expiring permits / Form As
 * - deletes notifications older than 90 days, and direct uploads that no form ever used
 * - deletes call recordings and text messages older than a year (calls.RETENTION_DAYS), phone locations after 90 days
 */
export async function runDailyJobs() {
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
  const overdue = await notifyOverduePayments();
  const ids = await notifyExpiringIds();
  const permits = await notifyExpiringPermits();
  const purged = await purgeOldNotifications();
  const mail = await sendPendingMail(100);
  const portal = await purgeExpiredPortalTokens();
  const staffCodes = await purgeOldStaffCodes();
  const webmailFailures = await purgeWebmailFailures();
  const websiteEnquiries = await purgeWebsiteEnquiries();
  const callsDeleted = await purgeOldCalls();
  const textsDeleted = await purgeOldSms();
  const locationsDeleted = await purgeOldLocations();
  const abandoned = await listOldObjects("incoming/", new Date(Date.now() - 24 * 3_600_000));
  for (const key of abandoned) await deleteObject(key);
  return {
    job: "daily",
    day: todayInDubai(),
    leadsReturnedToPool: leads,
    listingsExpired: listings,
    unitHoldsReleased: holds,
    portalListingsUnpublished: unpublished,
    paymentsNowDue: Number(due.numUpdatedRows),
    notifiedOverduePayments: overdue,
    notifiedExpiringIds: ids,
    notifiedExpiringPermits: permits,
    notificationsPurged: purged,
    mailSent: mail.sent,
    mailFailed: mail.failed,
    portalLinksPurged: portal.links,
    portalSessionsPurged: portal.sessions,
    staffCodesPurged: staffCodes,
    webmailFailuresPurged: webmailFailures,
    websiteEnquiriesPurged: websiteEnquiries,
    callRecordingsDeleted: callsDeleted,
    textMessagesDeleted: textsDeleted,
    locationPointsDeleted: locationsDeleted,
    abandonedUploadsDeleted: abandoned.length,
    ms: Date.now() - started,
  };
}
