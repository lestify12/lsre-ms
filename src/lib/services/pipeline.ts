import "server-only";
import { sql } from "kysely";
import { getDb } from "../db";
import { recordScope, type CurrentUser } from "../auth/permissions";
import type { DealStage, DealType } from "../db-types";
import { TERMINAL_STAGES } from "../domain/deal-stages";
import { subjectSelect, visibleDeals } from "./deals";

/**
 * Board columns. Secondary and off-plan deals have different stages, so the board groups them into five
 * steps that both kinds of deal go through. Each card still shows its exact stage.
 */
export const PIPELINE_COLUMNS = ["early", "offer", "contract", "approvals", "completion"] as const;
export type PipelineColumn = (typeof PIPELINE_COLUMNS)[number];

export const COLUMN_STAGES: Record<PipelineColumn, DealStage[]> = {
  early: ["viewing", "eoi"],
  offer: ["offer_accepted", "unit_reserved", "booked"],
  contract: ["form_b_signed", "mou_signed", "spa_signed"],
  approvals: ["mortgage_valuation", "noc_obtained", "mortgage_clearance", "oqood_registered"],
  completion: ["transfer_scheduled", "transferred", "commission_eligible", "commission_invoiced"],
};

const BOARD_LIMIT = 200;

const buyerSelect = sql<string | null>`(select string_agg(c.full_name, ', ' order by c.full_name) from deal_parties dp join contacts c on c.id = dp.contact_id where dp.deal_id = deals.id and dp.role = 'buyer')`;
const agentsSelect = sql<string[]>`coalesce((select array_agg(u.full_name order by da.is_primary desc, u.full_name) from deal_agents da join users u on u.id = da.user_id where da.deal_id = deals.id), '{}')`;
const photoSelect = sql<string | null>`(select lm.id from listing_media lm where lm.listing_id = deals.listing_id and lm.kind = 'photo' order by lm.sort_order, lm.id limit 1)`;
const sourceSelect = sql<string | null>`(select l.source::text from leads l where l.id = deals.lead_id)`;
/** Days in one stage after which an open deal is shown as stuck. */
export const STUCK_DAYS = 14;
const stageSinceSelect = sql<Date>`coalesce((select max(h.changed_at) from deal_stage_history h where h.deal_id = deals.id), deals.created_at)`;
const documentsSelect = sql<number>`(select count(*)::int from documents d where d.owner_type = 'deal' and d.owner_id = deals.id)`;
const activitiesSelect = sql<number>`(select count(*)::int from activities a where a.deal_id = deals.id)`;
const commissionSelect = sql<string | null>`(select sum(c.amount) from commissions c where c.deal_id = deals.id and c.status <> 'written_off')`;
/** The deal's next open task: what, when and who. */
const nextTask = (col: string) =>
  sql.raw(
    `(select ${col} from activities a join users u on u.id = a.user_id where a.deal_id = deals.id and a.completed_at is null and a.due_at is not null order by a.due_at limit 1)`,
  );

/** Open deals for the board, newest activity first within each column. */
export async function listPipeline(user: CurrentUser, filters: { type?: DealType; q?: string }) {
  let q = visibleDeals(user)
    .where("deals.stage", "not in", TERMINAL_STAGES)
    .select([
      "deals.id",
      "deals.reference",
      "deals.dealType",
      "deals.stage",
      "deals.agreedPrice",
      "deals.expectedCloseDate",
      subjectSelect.as("subject"),
      buyerSelect.as("buyers"),
      agentsSelect.as("agents"),
      photoSelect.as("photoId"),
      sourceSelect.as("source"),
      stageSinceSelect.as("stageSince"),
      documentsSelect.as("documents"),
      activitiesSelect.as("activities"),
      commissionSelect.as("commission"),
      sql<string | null>`${nextTask("coalesce(a.subject, a.type::text)")}`.as("nextTask"),
      sql<Date | null>`${nextTask("a.due_at")}`.as("nextTaskAt"),
      sql<string | null>`${nextTask("u.full_name")}`.as("nextTaskBy"),
    ]);
  if (filters.type) q = q.where("deals.dealType", "=", filters.type);
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) => eb.or([eb("deals.reference", "ilike", term), eb(subjectSelect, "ilike", term), eb(buyerSelect, "ilike", term)]));
  }
  const rows = await q.orderBy("deals.updatedAt", "desc").limit(BOARD_LIMIT + 1).execute();
  const truncated = rows.length > BOARD_LIMIT;
  const columns = Object.fromEntries(PIPELINE_COLUMNS.map((c) => [c, [] as typeof rows])) as Record<PipelineColumn, typeof rows>;
  for (const row of rows.slice(0, BOARD_LIMIT)) {
    const column = PIPELINE_COLUMNS.find((c) => COLUMN_STAGES[c].includes(row.stage));
    if (column) columns[column].push(row);
  }
  return { columns, rows: rows.slice(0, BOARD_LIMIT), truncated };
}

export type PipelineCard = Awaited<ReturnType<typeof listPipeline>>["columns"][PipelineColumn][number];

/** Change from last month to this month, in percent; null when last month was zero. */
function change(current: number, previous: number) {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}

/**
 * Headline figures for the deals page, over the deals and people the user can see:
 * pipeline value and expected commission (open deals), viewings and offers this month against last
 * month, and median days to close and win rate over the last 12 months.
 */
export async function pipelineOverview(user: CurrentUser) {
  const db = getDb();
  const monthStart = sql`date_trunc('month', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai'`;
  const lastMonthStart = sql`(date_trunc('month', now() at time zone 'Asia/Dubai') - interval '1 month') at time zone 'Asia/Dubai'`;

  const open = await visibleDeals(user)
    .where("deals.stage", "not in", TERMINAL_STAGES)
    .select([
      sql<number>`count(*)::int`.as("count"),
      sql<string>`coalesce(sum(deals.agreed_price), 0)`.as("value"),
      sql<string>`coalesce(sum((select sum(c.amount - c.received_amount) from commissions c where c.deal_id = deals.id and c.status in ('expected','eligible','invoiced'))), 0)`.as(
        "commission",
      ),
      // Closing this month: expected to close before the month is out (or already past due and still open).
      sql<number>`count(*) filter (where deals.expected_close_date < (date_trunc('month', now() at time zone 'Asia/Dubai') + interval '1 month')::date)::int`.as("closingCount"),
      sql<string>`coalesce(sum((select sum(c.amount - c.received_amount) from commissions c where c.deal_id = deals.id and c.status in ('expected','eligible','invoiced'))) filter (where deals.expected_close_date < (date_trunc('month', now() at time zone 'Asia/Dubai') + interval '1 month')::date), 0)`.as(
        "closingCommission",
      ),
      // Need attention: in the same stage for ${STUCK_DAYS}+ days, or the next task is overdue (as the progress rows mark them).
      sql<number>`count(*) filter (where ${stageSinceSelect} < now() - make_interval(days => ${STUCK_DAYS}) or exists (select 1 from activities a where a.deal_id = deals.id and a.completed_at is null and a.due_at < now()))::int`.as(
        "attentionCount",
      ),
    ])
    .executeTakeFirstOrThrow();

  const offers = await visibleDeals(user)
    .innerJoin("dealStageHistory as h", "h.dealId", "deals.id")
    .where("h.toStage", "in", ["offer_accepted", "unit_reserved"])
    .select([
      sql<number>`count(*) filter (where h.changed_at >= ${monthStart})::int`.as("current"),
      sql<number>`count(*) filter (where h.changed_at >= ${lastMonthStart} and h.changed_at < ${monthStart})::int`.as("previous"),
    ])
    .executeTakeFirstOrThrow();

  const scope = recordScope(user);
  const viewings = await db
    .selectFrom("activities")
    .innerJoin("users", "users.id", "activities.userId")
    .where("activities.type", "=", "viewing")
    .$if(scope === "own", (qb) => qb.where("activities.userId", "=", user.id))
    .$if(scope === "team", (qb) =>
      qb.where((eb) => eb.or([eb("activities.userId", "=", user.id), ...(user.teamId ? [eb("users.teamId", "=", user.teamId)] : [])])),
    )
    .select([
      sql<number>`count(*) filter (where coalesce(activities.due_at, activities.created_at) >= ${monthStart} and coalesce(activities.due_at, activities.created_at) < ${monthStart} + interval '1 month')::int`.as(
        "current",
      ),
      sql<number>`count(*) filter (where coalesce(activities.due_at, activities.created_at) >= ${lastMonthStart} and coalesce(activities.due_at, activities.created_at) < ${monthStart})::int`.as(
        "previous",
      ),
    ])
    .executeTakeFirstOrThrow();

  const received = await visibleDeals(user)
    .innerJoin("commissions as c", "c.dealId", "deals.id")
    .where(sql<boolean>`c.received_on >= date_trunc('year', now() at time zone 'Asia/Dubai')::date`)
    .select(sql<string>`coalesce(sum(c.received_amount), 0)`.as("amount"))
    .executeTakeFirstOrThrow();

  const finished = await visibleDeals(user)
    .where("deals.stage", "in", TERMINAL_STAGES)
    .where(sql<boolean>`coalesce(deals.closed_at, deals.updated_at) >= now() - interval '12 months'`)
    .select([
      sql<number>`count(*) filter (where deals.stage = 'closed')::int`.as("won"),
      sql<number>`count(*)::int`.as("total"),
      sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from deals.closed_at - deals.created_at) / 86400) filter (where deals.stage = 'closed' and deals.closed_at is not null)`.as(
        "medianDays",
      ),
    ])
    .executeTakeFirstOrThrow();

  return {
    openCount: open.count,
    pipelineValue: Number(open.value),
    expectedCommission: Number(open.commission),
    closingCount: open.closingCount,
    closingCommission: Number(open.closingCommission),
    attentionCount: open.attentionCount,
    receivedThisYear: Number(received.amount),
    viewings: { current: viewings.current, change: change(viewings.current, viewings.previous) },
    offers: { current: offers.current, change: change(offers.current, offers.previous) },
    medianDaysToClose: finished.medianDays === null ? null : Math.round(Number(finished.medianDays)),
    winRate: finished.total === 0 ? null : Math.round((finished.won / finished.total) * 100),
    finishedCount: finished.total,
  };
}

/** The steps a deal's progress bar shows, each covering one or more stages. */
export const PROGRESS_STEPS: Record<DealType, { key: string; stages: DealStage[] }[]> = {
  secondary: [
    { key: "offer", stages: ["viewing", "offer_accepted"] },
    { key: "formF", stages: ["form_b_signed", "mou_signed"] },
    { key: "mortgage", stages: ["mortgage_valuation"] },
    { key: "noc", stages: ["noc_obtained", "mortgage_clearance"] },
    { key: "transfer", stages: ["transfer_scheduled", "transferred"] },
  ],
  offplan: [
    { key: "eoi", stages: ["eoi"] },
    { key: "booking", stages: ["unit_reserved", "booked"] },
    { key: "spa", stages: ["spa_signed"] },
    { key: "oqood", stages: ["oqood_registered"] },
    { key: "commission", stages: ["commission_eligible", "commission_invoiced"] },
  ],
};

export function progressIndex(type: DealType, stage: DealStage): number {
  return PROGRESS_STEPS[type].findIndex((s) => s.stages.includes(stage));
}
