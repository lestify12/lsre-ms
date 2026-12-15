import "server-only";
import { sql } from "kysely";
import type { DealStage } from "../db-types";
import { getDb } from "../db";
import { can, recordScope, type CurrentUser } from "../auth/permissions";
import { OPEN_LEAD_STATUSES } from "../domain/lead-routing";
import { TERMINAL_STAGES } from "../domain/deal-stages";
import { addDays, todayInDubai } from "../format";
import { visibleContacts } from "./contacts";
import { visibleDeals } from "./deals";
import { feeRuleOr } from "./fee-rules";

const EXPIRY_WINDOW_DAYS = 30;

export async function dashboardData(user: CurrentUser) {
  const db = getDb();
  const today = todayInDubai();
  const scope = recordScope(user);
  const idAlertDays = await feeRuleOr("id_expiry_alert_days", EXPIRY_WINDOW_DAYS);
  const showLeads = can(user, "manageLeads");
  const showDeals = can(user, "manageDeals") || can(user, "manageCommissions");
  const showCompliance = can(user, "reviewKyc");
  const showListings = can(user, "manageListings");
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const [leadStats, poolCount, dealStats, stageCounts, commission, tasks, pendingKyc, expiringIds, expiringListings, amlReports, recentDeals] = await Promise.all([
    showLeads
      ? db
          .selectFrom("leads")
          .select((eb) => [
            eb.fn.countAll<string>().as("open"),
            eb.fn
              .count<string>("leads.id")
              .filterWhere(sql<boolean>`coalesce(last_activity_at, assigned_at, created_at) < now() - interval '2 days'`)
              .as("idle"),
          ])
          .where("ownerUserId", "=", user.id)
          .where("status", "in", OPEN_LEAD_STATUSES)
          .executeTakeFirstOrThrow()
      : null,
    showLeads
      ? db
          .selectFrom("leads")
          .select((eb) => eb.fn.countAll<string>().as("n"))
          .where("status", "=", "in_pool")
          .$if(scope !== "all", (qb) => (user.teamId ? qb.where("teamId", "=", user.teamId) : qb.where(sql<boolean>`false`)))
          .executeTakeFirstOrThrow()
      : null,
    showDeals
      ? visibleDeals(user)
          .select((eb) => [eb.fn.countAll<string>().as("open"), eb.fn.sum<string | null>("deals.agreedPrice").as("value")])
          .where("deals.stage", "not in", TERMINAL_STAGES)
          .executeTakeFirstOrThrow()
      : null,
    showDeals
      ? visibleDeals(user)
          .select(["deals.dealType", "deals.stage", (eb) => eb.fn.countAll<string>().as("n")])
          .where("deals.stage", "not in", TERMINAL_STAGES)
          .groupBy(["deals.dealType", "deals.stage"])
          .execute()
      : [],
    showDeals
      ? db
          .selectFrom("commissions")
          .select((eb) => [
            eb.fn.sum<string | null>("commissions.amount").filterWhere("commissions.status", "in", ["expected", "eligible", "invoiced"]).as("expected"),
            eb.fn.sum<string | null>("commissions.receivedAmount").filterWhere("commissions.receivedOn", ">=", yearStart).as("received"),
          ])
          .where("commissions.dealId", "in", visibleDeals(user).select("deals.id"))
          .executeTakeFirstOrThrow()
      : null,
    db
      .selectFrom("activities")
      .leftJoin("contacts", "contacts.id", "activities.contactId")
      .select(["activities.id", "activities.type", "activities.subject", "activities.dueAt", "activities.leadId", "activities.dealId", "activities.contactId", "contacts.fullName as contactName"])
      .where("activities.userId", "=", user.id)
      .where("activities.completedAt", "is", null)
      .where("activities.dueAt", "is not", null)
      .where("activities.dueAt", "<", sql<Date>`(${addDays(today, 1)}::date)::timestamp at time zone 'Asia/Dubai'`)
      .orderBy("activities.dueAt")
      .limit(15)
      .execute(),
    showCompliance
      ? db
          .selectFrom("kycChecks")
          .innerJoin("contacts", "contacts.id", "kycChecks.contactId")
          .select(["kycChecks.id", "kycChecks.cddLevel", "kycChecks.createdAt", "contacts.id as contactId", "contacts.fullName"])
          .where("kycChecks.status", "=", "pending")
          .orderBy("kycChecks.createdAt")
          .limit(20)
          .execute()
      : [],
    db
      .selectFrom("contactIdentityDocuments")
      .innerJoin("contacts", "contacts.id", "contactIdentityDocuments.contactId")
      .select(["contactIdentityDocuments.id", "contactIdentityDocuments.docType", "contactIdentityDocuments.expiryDate", "contacts.id as contactId", "contacts.fullName"])
      .where("contactIdentityDocuments.expiryDate", "<=", addDays(today, idAlertDays))
      .where("contactIdentityDocuments.expiryDate", ">=", addDays(today, -365))
      .where("contactIdentityDocuments.contactId", "in", visibleContacts(user, "write").select("contacts.id"))
      // Hide documents that already have a newer replacement.
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom("contactIdentityDocuments as newer")
              .select("newer.id")
              .whereRef("newer.contactId", "=", "contactIdentityDocuments.contactId")
              .whereRef("newer.docType", "=", "contactIdentityDocuments.docType")
              .whereRef("newer.expiryDate", ">", "contactIdentityDocuments.expiryDate"),
          ),
        ),
      )
      .orderBy("contactIdentityDocuments.expiryDate")
      .limit(20)
      .execute(),
    showListings
      ? db
          .selectFrom("listings")
          .innerJoin("properties", "properties.id", "listings.propertyId")
          .leftJoin("buildings", "buildings.id", "properties.buildingId")
          .select(["listings.id", "listings.reference", "listings.permitExpiry", "listings.sellerAgreementExpiry", "buildings.name as buildingName", "properties.unitNumber"])
          .where("listings.status", "in", ["active", "under_offer"])
          .where((eb) =>
            eb.or([eb("listings.permitExpiry", "<=", addDays(today, EXPIRY_WINDOW_DAYS)), eb("listings.sellerAgreementExpiry", "<=", addDays(today, EXPIRY_WINDOW_DAYS))]),
          )
          .$if(!can(user, "manageAnyListing"), (qb) => qb.where("listings.listingAgentId", "=", user.id))
          .orderBy("listings.permitExpiry")
          .limit(20)
          .execute()
      : [],
    showCompliance
      ? db
          .selectFrom("amlReports")
          .leftJoin("deals", "deals.id", "amlReports.dealId")
          .select(["amlReports.id", "amlReports.reason", "amlReports.createdAt", "amlReports.dealId", "deals.reference as dealReference"])
          .where("amlReports.status", "=", "to_submit")
          .orderBy("amlReports.createdAt")
          .execute()
      : [],
    showDeals
      ? visibleDeals(user)
          .select(["deals.id", "deals.reference", "deals.stage", "deals.agreedPrice", "deals.updatedAt"])
          .orderBy("deals.updatedAt", "desc")
          .limit(8)
          .execute()
      : [],
  ]);

  return {
    leadStats,
    poolCount: poolCount ? Number(poolCount.n) : null,
    dealStats,
    stageCounts: stageCounts as { dealType: "secondary" | "offplan"; stage: DealStage; n: string }[],
    commission,
    tasks,
    pendingKyc,
    expiringIds,
    expiringListings,
    amlReports,
    recentDeals,
    today,
  };
}
