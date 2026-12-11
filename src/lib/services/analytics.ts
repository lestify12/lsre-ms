import "server-only";
import { sql } from "kysely";
import { getDb } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { eligibilityDate, lastMonths, nextMonths, type ForecastPayment } from "../domain/commission-forecast";
import { DomainError } from "../errors";
import { todayInDubai } from "../format";
import { commissionTermsFor } from "./projects";

/**
 * Management analytics (SPEC phase 3): trends over the last 12 months, the lead-to-close funnel, how long
 * deals take, which lead sources bring closed business, and when off-plan developer commission should come in.
 * Sales managers see their own team. Amounts are AED excluding VAT.
 */

export const ANALYTICS_MONTHS = 12;
type Scope = { teamId: string | null };

export function analyticsScope(user: CurrentUser, requestedTeamId?: string | null): Scope {
  if (!can(user, "viewAnalytics")) throw new DomainError("forbidden");
  if (user.role === "sales_manager") return { teamId: user.teamId ?? "00000000-0000-0000-0000-000000000000" };
  return { teamId: requestedTeamId ?? null };
}

const teamFilter = (scope: Scope, col: string) => (scope.teamId ? sql`and ${sql.ref(col)} = ${scope.teamId}` : sql``);
const dubaiMonth = (col: string) => sql.raw(`to_char(${col} at time zone 'Asia/Dubai', 'YYYY-MM')`);

export type MonthPoint = { month: string; leads: number; dealsClosed: number; closedValue: number; commissionReceived: number };

/** Leads, closed deals and commission received per month, for the last 12 months (including this one). */
export async function monthlyTrend(scope: Scope, today = todayInDubai()): Promise<MonthPoint[]> {
  const months = lastMonths(today, ANALYTICS_MONTHS);
  const from = `${months[0]}-01`;
  const db = getDb();
  const [leads, deals, received] = await Promise.all([
    sql<{ month: string; n: string }>`
      select ${dubaiMonth("l.created_at")} as month, count(*)::text as n
      from leads l
      where l.created_at >= (${from}::date)::timestamp at time zone 'Asia/Dubai' ${teamFilter(scope, "l.team_id")}
      group by 1`.execute(db),
    sql<{ month: string; n: string; value: string | null }>`
      select ${dubaiMonth("d.closed_at")} as month, count(*)::text as n, sum(d.agreed_price)::text as value
      from deals d
      where d.stage = 'closed' and d.closed_at >= (${from}::date)::timestamp at time zone 'Asia/Dubai' ${teamFilter(scope, "d.team_id")}
      group by 1`.execute(db),
    sql<{ month: string; amount: string | null }>`
      select to_char(c.received_on, 'YYYY-MM') as month, sum(c.received_amount)::text as amount
      from commissions c join deals d on d.id = c.deal_id
      where c.received_on >= ${from}::date ${teamFilter(scope, "d.team_id")}
      group by 1`.execute(db),
  ]);
  return months.map((month) => {
    const deal = deals.rows.find((r) => r.month === month);
    return {
      month,
      leads: Number(leads.rows.find((r) => r.month === month)?.n ?? 0),
      dealsClosed: Number(deal?.n ?? 0),
      closedValue: Number(deal?.value ?? 0),
      commissionReceived: Number(received.rows.find((r) => r.month === month)?.amount ?? 0),
    };
  });
}

export type FunnelStep = { step: "leads" | "contacted" | "viewing" | "deal" | "closed"; count: number };

/** Of the leads created in the last 12 months: how many were contacted, viewed, turned into a deal, and closed. */
export async function leadFunnel(scope: Scope, today = todayInDubai()): Promise<FunnelStep[]> {
  const from = `${lastMonths(today, ANALYTICS_MONTHS)[0]}-01`;
  const { rows } = await sql<{ leads: string; contacted: string; viewing: string; deal: string; closed: string }>`
    with l as (
      select l.id, l.status,
        exists (select 1 from activities a where a.lead_id = l.id and a.type <> 'task') as touched,
        exists (select 1 from activities a where a.lead_id = l.id and a.type = 'viewing') as viewed,
        exists (select 1 from deals d where d.lead_id = l.id) as has_deal,
        exists (select 1 from deals d where d.lead_id = l.id and d.stage = 'closed') as won
      from leads l
      where l.created_at >= (${from}::date)::timestamp at time zone 'Asia/Dubai' ${teamFilter(scope, "l.team_id")}
    )
    select count(*)::text as leads,
      count(*) filter (where touched or has_deal or status not in ('new', 'in_pool'))::text as contacted,
      count(*) filter (where viewed or has_deal or status in ('viewing', 'negotiating', 'converted'))::text as viewing,
      count(*) filter (where has_deal or status = 'converted')::text as deal,
      count(*) filter (where won)::text as closed
    from l`.execute(getDb());
  const r = rows[0];
  return (["leads", "contacted", "viewing", "deal", "closed"] as const).map((step) => ({ step, count: Number(r?.[step] ?? 0) }));
}

/** Median days from a deal being opened to closing, by deal type, for deals closed in the last 12 months. */
export async function timeToClose(scope: Scope, today = todayInDubai()) {
  const from = `${lastMonths(today, ANALYTICS_MONTHS)[0]}-01`;
  const { rows } = await sql<{ dealType: string; deals: string; medianDays: string | null }>`
    select d.deal_type, count(*)::text as deals,
      round(percentile_cont(0.5) within group (order by extract(epoch from d.closed_at - d.created_at) / 86400)::numeric, 0)::text as median_days
    from deals d
    where d.stage = 'closed' and d.closed_at >= (${from}::date)::timestamp at time zone 'Asia/Dubai' ${teamFilter(scope, "d.team_id")}
    group by d.deal_type`.execute(getDb());
  return rows;
}

/** Closed business by the source of the lead it came from (last 12 months), largest first. */
export async function closedBySource(scope: Scope, today = todayInDubai()) {
  const from = `${lastMonths(today, ANALYTICS_MONTHS)[0]}-01`;
  const { rows } = await sql<{ source: string; deals: string; value: string }>`
    select coalesce(l.source::text, 'none') as source, count(*)::text as deals, coalesce(sum(d.agreed_price), 0)::text as value
    from deals d left join leads l on l.id = d.lead_id
    where d.stage = 'closed' and d.closed_at >= (${from}::date)::timestamp at time zone 'Asia/Dubai' ${teamFilter(scope, "d.team_id")}
    group by 1
    order by sum(d.agreed_price) desc nulls last`.execute(getDb());
  return rows;
}

export type ForecastMonth = { month: string; amount: number; deals: number };

/**
 * Off-plan developer commission still to come, by the month the buyer's schedule should reach the developer's
 * threshold. "Due now" is commission already eligible (or past due) but not yet received.
 */
export async function developerCommissionForecast(scope: Scope, today = todayInDubai()) {
  const db = getDb();
  const commissions = await db
    .selectFrom("commissions as c")
    .innerJoin("deals as d", "d.id", "c.dealId")
    .innerJoin("projectUnits as u", "u.id", "d.projectUnitId")
    .select(["c.id", "c.dealId", "c.status", "c.amount", "c.receivedAmount", "d.agreedPrice", "u.projectId"])
    .where("c.payer", "=", "developer")
    .where("c.status", "in", ["expected", "eligible", "invoiced"])
    .where("d.stage", "not in", ["cancelled", "fallen_through"])
    .$if(Boolean(scope.teamId), (q) => q.where("d.teamId", "=", scope.teamId!))
    .execute();
  const payments = commissions.length
    ? await db
        .selectFrom("dealPayments")
        .select(["dealId", "kind", "amountDue", "amountPaid", "dueDate", "status"])
        .where("dealId", "in", commissions.map((c) => c.dealId))
        .execute()
    : [];
  const terms = new Map<string, number>();
  const months = nextMonths(today, ANALYTICS_MONTHS);
  const byMonth = new Map<string, ForecastMonth>(months.map((month) => [month, { month, amount: 0, deals: 0 }]));
  let dueNow = 0;
  let later = 0;
  let unscheduled = 0;
  for (const c of commissions) {
    const outstanding = Math.max(0, Number(c.amount) - Number(c.receivedAmount));
    if (outstanding === 0) continue;
    if (c.status !== "expected") {
      dueNow += outstanding;
      continue;
    }
    if (!terms.has(c.projectId)) terms.set(c.projectId, Number((await commissionTermsFor(c.projectId, today))?.eligibilityPct ?? 0));
    const when = c.agreedPrice
      ? eligibilityDate(c.agreedPrice, terms.get(c.projectId)!, payments.filter((p) => p.dealId === c.dealId) as ForecastPayment[], today)
      : null;
    if (!when) {
      unscheduled += outstanding;
      continue;
    }
    const slot = byMonth.get(when.slice(0, 7));
    if (slot) {
      slot.amount += outstanding;
      slot.deals += 1;
    } else later += outstanding;
  }
  return { months: [...byMonth.values()], dueNow, later, unscheduled };
}
