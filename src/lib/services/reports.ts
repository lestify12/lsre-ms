import "server-only";
import { sql } from "kysely";
import { getDb } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";

/**
 * Management reports (SPEC 3.7 and 3.12). Sales managers see their own team; management, finance,
 * compliance and admin see the whole company. Amounts are AED excluding VAT unless named otherwise.
 * Dates are compared in Asia/Dubai.
 */

export type ReportRange = { from: string; to: string };
type Scope = { teamId: string | null };

export function reportScope(user: CurrentUser, requestedTeamId?: string | null): Scope {
  if (!can(user, "viewReports")) throw new DomainError("forbidden");
  if (user.role === "sales_manager") return { teamId: user.teamId ?? "00000000-0000-0000-0000-000000000000" };
  return { teamId: requestedTeamId ?? null };
}

const dubaiDate = (col: string) => sql.raw(`(${col} at time zone 'Asia/Dubai')::date`);
const teamFilter = (scope: Scope, col: string) => (scope.teamId ? sql`and ${sql.ref(col)} = ${scope.teamId}` : sql``);

/** Commission by status: what is expected, earned, invoiced, received or written off. */
export async function commissionPipeline(scope: Scope) {
  const { rows } = await sql<{ status: string; count: string; amount: string; outstanding: string }>`
    select c.status, count(*)::text as count, sum(c.amount)::text as amount,
           sum(greatest(c.amount + c.vat_amount - c.received_amount, 0))::text as outstanding
    from commissions c join deals d on d.id = c.deal_id
    where true ${teamFilter(scope, "d.team_id")}
    group by c.status`.execute(getDb());
  return rows;
}

/** Commission by agent (each agent's split amounts), with what is received and paid out. */
export async function commissionByAgent(scope: Scope, range: ReportRange) {
  const { rows } = await sql<{ userId: string; fullName: string; teamName: string | null; expected: string; received: string; paidOut: string; deals: string }>`
    select u.id as user_id, u.full_name, t.name as team_name,
           sum(s.amount) filter (where c.status <> 'written_off')::text as expected,
           sum(s.amount) filter (where c.status = 'received')::text as received,
           sum(s.amount) filter (where s.payout_status = 'paid')::text as paid_out,
           count(distinct d.id)::text as deals
    from commission_splits s
    join commissions c on c.id = s.commission_id
    join deals d on d.id = c.deal_id
    join users u on u.id = s.user_id
    left join teams t on t.id = u.team_id
    where s.beneficiary in ('agent', 'listing_agent', 'manager')
      and ${dubaiDate("d.created_at")} <= ${range.to}::date
      and (d.closed_at is null or ${dubaiDate("d.closed_at")} >= ${range.from}::date)
      ${teamFilter(scope, "d.team_id")}
    group by u.id, u.full_name, t.name
    order by sum(s.amount) filter (where c.status <> 'written_off') desc nulls last`.execute(getDb());
  return rows;
}

export async function commissionByTeam(scope: Scope) {
  const { rows } = await sql<{ teamName: string | null; expected: string; received: string; outstanding: string }>`
    select t.name as team_name,
           sum(c.amount) filter (where c.status <> 'written_off')::text as expected,
           sum(c.received_amount)::text as received,
           sum(greatest(c.amount + c.vat_amount - c.received_amount, 0)) filter (where c.status not in ('received', 'written_off'))::text as outstanding
    from commissions c join deals d on d.id = c.deal_id left join teams t on t.id = d.team_id
    where true ${teamFilter(scope, "d.team_id")}
    group by t.name order by t.name nulls last`.execute(getDb());
  return rows;
}

/** Unpaid developer commission by how long ago it became payable (SPEC 3.7). Amounts include VAT. */
export async function developerAging(scope: Scope, today: string) {
  const { rows } = await sql<{ developerId: string; name: string; notDue: string; d0to30: string; d31to60: string; d61to90: string; over90: string; total: string }>`
    with open as (
      select dev.id, dev.name, c.eligible_on,
             greatest(c.amount + c.vat_amount - c.received_amount, 0) as due
      from commissions c
      join developers dev on dev.id = c.payer_developer_id
      join deals d on d.id = c.deal_id
      where c.payer = 'developer' and c.status not in ('received', 'written_off') ${teamFilter(scope, "d.team_id")}
    )
    select id as developer_id, name,
      coalesce(sum(due) filter (where eligible_on is null), 0)::text as not_due,
      coalesce(sum(due) filter (where ${today}::date - eligible_on between 0 and 30), 0)::text as d0to30,
      coalesce(sum(due) filter (where ${today}::date - eligible_on between 31 and 60), 0)::text as d31to60,
      coalesce(sum(due) filter (where ${today}::date - eligible_on between 61 and 90), 0)::text as d61to90,
      coalesce(sum(due) filter (where ${today}::date - eligible_on > 90), 0)::text as over90,
      sum(due)::text as total
    from open group by id, name order by sum(due) desc`.execute(getDb());
  return rows;
}

/** Commission received per month (by the date it was received). */
export async function revenueByMonth(scope: Scope, range: ReportRange) {
  const { rows } = await sql<{ month: string; received: string }>`
    select to_char(c.received_on, 'YYYY-MM') as month, sum(least(c.received_amount, c.amount + c.vat_amount) * c.amount / nullif(c.amount + c.vat_amount, 0))::text as received
    from commissions c join deals d on d.id = c.deal_id
    where c.received_on between ${range.from}::date and ${range.to}::date ${teamFilter(scope, "d.team_id")}
    group by 1 order by 1`.execute(getDb());
  return rows;
}

/** Leads created in the range by source, and what became of them. */
export async function leadsBySource(scope: Scope, range: ReportRange) {
  const { rows } = await sql<{ source: string; total: string; converted: string; lost: string; open: string }>`
    select l.source, count(*)::text as total,
           count(*) filter (where l.status = 'converted')::text as converted,
           count(*) filter (where l.status = 'lost')::text as lost,
           count(*) filter (where l.status not in ('converted', 'lost'))::text as open
    from leads l
    where ${dubaiDate("l.created_at")} between ${range.from}::date and ${range.to}::date ${teamFilter(scope, "l.team_id")}
    group by l.source order by count(*) desc`.execute(getDb());
  return rows;
}

/** Per team: hours from assignment to the agent's first logged activity, and leads reclaimed to the pool. */
export async function leadResponse(scope: Scope, range: ReportRange) {
  const { rows } = await sql<{ teamName: string | null; assigned: string; medianHours: string | null; noActivity: string; reclaimed: string }>`
    with firsts as (
      select l.id, l.team_id, la.created_at as assigned_at,
             (select min(a.created_at) from activities a where a.lead_id = l.id and a.user_id = la.to_user_id and a.created_at >= la.created_at) as first_at
      from lead_assignments la join leads l on l.id = la.lead_id
      where la.to_user_id is not null
        and ${dubaiDate("la.created_at")} between ${range.from}::date and ${range.to}::date ${teamFilter(scope, "l.team_id")}
    ),
    reclaims as (
      select l.team_id, count(*) as n from lead_assignments la join leads l on l.id = la.lead_id
      where la.reason = 'pool_reclaim' and ${dubaiDate("la.created_at")} between ${range.from}::date and ${range.to}::date
      group by l.team_id
    )
    select t.name as team_name, count(f.id)::text as assigned,
           round((percentile_cont(0.5) within group (order by extract(epoch from f.first_at - f.assigned_at) / 3600))::numeric, 1)::text as median_hours,
           count(f.id) filter (where f.first_at is null)::text as no_activity,
           coalesce(max(r.n), 0)::text as reclaimed
    from firsts f left join teams t on t.id = f.team_id left join reclaims r on r.team_id is not distinct from f.team_id
    group by t.name order by t.name nulls last`.execute(getDb());
  return rows;
}

/** Deals closed in the range per primary agent. */
export async function agentRanking(scope: Scope, range: ReportRange) {
  const { rows } = await sql<{ fullName: string; teamName: string | null; closed: string; value: string; open: string }>`
    select u.full_name, t.name as team_name,
           count(*) filter (where d.stage = 'closed' and ${dubaiDate("d.closed_at")} between ${range.from}::date and ${range.to}::date)::text as closed,
           coalesce(sum(d.agreed_price) filter (where d.stage = 'closed' and ${dubaiDate("d.closed_at")} between ${range.from}::date and ${range.to}::date), 0)::text as value,
           count(*) filter (where d.stage not in ('closed', 'fallen_through', 'cancelled'))::text as open
    from deal_agents da join deals d on d.id = da.deal_id join users u on u.id = da.user_id left join teams t on t.id = u.team_id
    where da.is_primary ${teamFilter(scope, "d.team_id")}
    group by u.full_name, t.name
    order by 4 desc, 3 desc, 5 desc`.execute(getDb());
  return rows;
}

/** Clients rated high risk or PEP on their latest KYC check (compliance). */
export async function highRiskClients(scope: Scope) {
  const { rows } = await sql<{ id: string; fullName: string; risk: string | null; isPep: boolean | null; status: string; ownerName: string | null; reviewedAt: Date | null }>`
    select c.id, c.full_name, k.risk, k.is_pep, k.status, u.full_name as owner_name, k.reviewed_at
    from contacts c
    join lateral (select * from kyc_checks k where k.contact_id = c.id order by k.created_at desc limit 1) k on true
    left join users u on u.id = c.owner_user_id
    where (k.risk = 'high' or k.is_pep) ${teamFilter(scope, "u.team_id")}
    order by k.reviewed_at desc nulls last`.execute(getDb());
  return rows;
}
