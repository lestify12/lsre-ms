import "server-only";
import { sql } from "kysely";
import type { CurrentUser } from "../auth/permissions";
import type { LeadStatus } from "../db-types";
import type { LeadView } from "./leads";
import { visibleLeads } from "./leads";

/** Board columns, in the order a lead moves through them. Converted and lost leads stay in the list. */
export const LEAD_BOARD_COLUMNS = ["in_pool", "new", "contacted", "qualified", "viewing", "negotiating"] as const satisfies readonly LeadStatus[];
export type LeadBoardColumn = (typeof LEAD_BOARD_COLUMNS)[number];

const BOARD_LIMIT = 300;

/** How many open leads sit at each stage, for the pipeline strip; same view and search as the list. */
export async function leadStageCounts(user: CurrentUser, filters: { view: LeadView; q?: string }) {
  let q = visibleLeads(user)
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .where("leads.status", "in", [...LEAD_BOARD_COLUMNS])
    .select(["leads.status", sql<number>`count(*)::int`.as("n")])
    .groupBy("leads.status");
  if (filters.view === "mine") q = q.where("leads.ownerUserId", "=", user.id);
  if (filters.view === "pool") q = q.where("leads.status", "=", "in_pool");
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("contacts.fullName", "ilike", term), eb("contacts.primaryPhone", "ilike", term), eb("contacts.email", "ilike", term)]));
  }
  const rows = await q.execute();
  return Object.fromEntries(LEAD_BOARD_COLUMNS.map((c) => [c, rows.find((r) => r.status === c)?.n ?? 0])) as Record<LeadBoardColumn, number>;
}

const activitiesSelect = sql<number>`(select count(*)::int from activities a where a.lead_id = leads.id)`;
const lastTouchSelect = sql<Date>`coalesce(leads.last_activity_at, leads.assigned_at, leads.created_at)`;

/** Open leads for the board, most recently touched first in each column. */
export async function listLeadBoard(user: CurrentUser, filters: { view: LeadView; q?: string }) {
  let q = visibleLeads(user)
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .leftJoin("users as owner", "owner.id", "leads.ownerUserId")
    .leftJoin("teams", "teams.id", "leads.teamId")
    .where("leads.status", "in", [...LEAD_BOARD_COLUMNS])
    .select([
      "leads.id",
      "leads.status",
      "leads.leadType",
      "leads.source",
      "leads.budgetMax",
      "leads.bedroomsMin",
      "leads.bedroomsMax",
      "leads.createdAt",
      "contacts.fullName",
      "contacts.fullNameAr",
      "contacts.primaryPhone",
      "owner.fullName as ownerName",
      "teams.name as teamName",
      lastTouchSelect.as("lastTouch"),
      activitiesSelect.as("activities"),
    ]);
  if (filters.view === "mine") q = q.where("leads.ownerUserId", "=", user.id);
  if (filters.view === "pool") q = q.where("leads.status", "=", "in_pool");
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("contacts.fullName", "ilike", term), eb("contacts.primaryPhone", "ilike", term), eb("contacts.email", "ilike", term)]));
  }
  const rows = await q.orderBy(lastTouchSelect, "desc").limit(BOARD_LIMIT + 1).execute();
  const columns = Object.fromEntries(LEAD_BOARD_COLUMNS.map((c) => [c, [] as typeof rows])) as Record<LeadBoardColumn, typeof rows>;
  for (const row of rows.slice(0, BOARD_LIMIT)) columns[row.status as LeadBoardColumn]?.push(row);
  return { columns, truncated: rows.length > BOARD_LIMIT };
}

export type LeadBoardCard = Awaited<ReturnType<typeof listLeadBoard>>["columns"][LeadBoardColumn][number];

function change(current: number, previous: number) {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}

/**
 * Headline figures for the leads page over the leads the user can see: new leads this month against last
 * month, leads still waiting for a first contact, the median time from a lead arriving to its first logged
 * activity (leads from the last 30 days), the team pool, and how many leads became deals (last 12 months).
 */
export async function leadOverview(user: CurrentUser) {
  const monthStart = sql`date_trunc('month', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai'`;
  const lastMonthStart = sql`(date_trunc('month', now() at time zone 'Asia/Dubai') - interval '1 month') at time zone 'Asia/Dubai'`;
  const firstActivity = sql`(select min(a.created_at) from activities a where a.lead_id = leads.id)`;
  const becameDeal = sql<boolean>`(leads.status = 'converted' or exists (select 1 from deals d where d.lead_id = leads.id))`;

  const r = await visibleLeads(user)
    .select([
      sql<number>`count(*) filter (where leads.created_at >= ${monthStart})::int`.as("newThisMonth"),
      sql<number>`count(*) filter (where leads.created_at >= ${lastMonthStart} and leads.created_at < ${monthStart})::int`.as("newLastMonth"),
      sql<number>`count(*) filter (where leads.status = 'new')::int`.as("waiting"),
      sql<number>`count(*) filter (where leads.status = 'in_pool')::int`.as("inPool"),
      sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from ${firstActivity} - leads.created_at) / 3600) filter (where leads.created_at >= now() - interval '30 days' and ${firstActivity} is not null)`.as(
        "medianResponseHours",
      ),
      sql<number>`count(*) filter (where leads.created_at >= now() - interval '12 months')::int`.as("yearTotal"),
      sql<number>`count(*) filter (where leads.created_at >= now() - interval '12 months' and ${becameDeal})::int`.as("yearConverted"),
    ])
    .executeTakeFirstOrThrow();

  return {
    newThisMonth: r.newThisMonth,
    newChange: change(r.newThisMonth, r.newLastMonth),
    waiting: r.waiting,
    inPool: r.inPool,
    medianResponseHours: r.medianResponseHours === null ? null : Number(r.medianResponseHours),
    conversionRate: r.yearTotal === 0 ? null : Math.round((r.yearConverted / r.yearTotal) * 100),
    yearConverted: r.yearConverted,
  };
}
