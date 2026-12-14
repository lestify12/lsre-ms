import Link from "next/link";
import { BarList, ColumnChart } from "@/components/charts";
import { Badge, Card, Empty, LinkButton, NoAccess, PageHeader, Stat, StatGroup, Table, Td, Th } from "@/components/ui";
import { fmt, intlLocale, type Locale } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAed, formatDateTime, formatNumber, formatPct } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { agentPerformance, marketingOverview, PERIODS, recentActivity, type Period } from "@/lib/services/marketing/analytics";
import { listMarketingApprovals } from "@/lib/services/marketing/approvals";
import { activityText, DemoBanner, PeriodTabs, PlatformTag } from "./_ui";

export default async function MarketingOverviewPage({ searchParams }: PageProps<"/[locale]/marketing">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewMarketing")) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const o = mk.overview;
  const raw = searchParam(await searchParams, "period");
  const period: Period = raw && raw in PERIODS ? (raw as Period) : "30d";
  const canApprove = can(user, "approveMarketingPosts") || can(user, "approveMarketingCampaigns");
  const [data, agents, activity, approvals] = await Promise.all([
    marketingOverview(user, period),
    agentPerformance(user, period),
    recentActivity(user),
    canApprove ? listMarketingApprovals(user, { view: "to_decide" }) : Promise.resolve([]),
  ]);
  const x = data.metrics;
  const base = `/${locale}/marketing`;
  const num = (v: number | null) => (v === null ? "—" : formatNumber(v, locale, 0));
  const aed = (v: number | null) => (v === null ? "—" : formatAed(v, locale, 0));
  const month = monthFormatter(locale);
  const platformTotal = data.leadsByPlatform.reduce((s, p) => s + p.value, 0);

  return (
    <>
      <PageHeader
        title={o.title}
        subtitle={data.personal ? o.personalSubtitle : o.subtitle}
        actions={
          <>
            <LinkButton href={`${base}/inbox`} variant="secondary">{mk.nav.inbox}</LinkButton>
            <LinkButton href={`${base}/leads/new`}>{mk.leads.new}</LinkButton>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <PeriodTabs base={base} period={period} m={m} />
      </div>
      {x.spendIsDemo ? <DemoBanner m={m} /> : null}

      <div className="grid items-start gap-3 xl:grid-cols-3">
        <StatGroup title={o.groupLeads} className="xl:col-span-1">
          <Stat label={o.totalLeads} value={num(x.totalLeads)} note={o.inPeriod} href={`${base}/leads`} />
          <Stat label={o.conversionRate} value={x.conversionRate === null ? "—" : formatPct(x.conversionRate.toFixed(1), locale)} note={o.conversionNote} />
          <Stat label={o.followUpsDue} value={num(x.followUpsDue)} tone={x.followUpsDue > 0 ? "amber" : undefined} href={`${base}/leads?view=due`} />
        </StatGroup>
        <StatGroup title={o.groupInbox}>
          <Stat label={o.newInquiries} value={num(x.newInquiries)} note={o.inPeriod} />
          <Stat label={o.activeConversations} value={num(x.activeConversations)} note={o.now} href={`${base}/inbox`} />
          <Stat
            label={o.unassignedConversations}
            value={num(x.unassignedConversations)}
            tone={x.unassignedConversations > 0 ? "amber" : undefined}
            href={`${base}/inbox?view=unassigned`}
          />
        </StatGroup>
        {data.showContent ? (
          <StatGroup title={o.groupContent} hint={x.spendIsDemo ? mk.demoData : undefined}>
            <Stat label={o.publishedPosts} value={num(x.publishedPosts)} note={o.inPeriod} href={`${base}/planner`} />
            <Stat label={o.scheduledPosts} value={num(x.scheduledPosts)} note={o.now} href={`${base}/planner`} />
            <Stat label={o.activeCampaigns} value={num(x.activeCampaigns)} href={`${base}/campaigns?status=active`} />
            <Stat label={o.adSpend} value={aed(x.adSpend)} note={x.spendIsDemo ? mk.demoData : o.inPeriod} />
            <Stat label={o.costPerLead} value={aed(x.costPerLead)} note={o.cplNote} />
          </StatGroup>
        ) : null}
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <Card title={o.leadsByPlatform}>
          {platformTotal === 0 ? (
            <Empty>{o.noData}</Empty>
          ) : (
            <BarList
              title={o.leadsByPlatform}
              data={data.leadsByPlatform.map((p) => ({ key: p.key, label: mk.platform[p.key], value: p.value, display: num(p.value) }))}
            />
          )}
        </Card>
        <Card title={o.leadsByCampaign}>
          {data.leadsByCampaign.length === 0 ? (
            <Empty>{o.noData}</Empty>
          ) : (
            <BarList
              title={o.leadsByCampaign}
              data={data.leadsByCampaign.map((c) => ({ key: c.key, label: c.name ?? o.noCampaign, value: c.value, display: num(c.value) }))}
            />
          )}
        </Card>
        <Card title={o.monthlyLeads}>
          <ColumnChart
            locale={locale}
            title={o.monthlyLeads}
            tableLabel={o.tableView}
            columnLabel={o.month}
            valueLabel={o.leadsCount}
            data={data.monthlyLeads.map((p) => ({ key: p.key, label: month(p.key), value: p.value, display: num(p.value) }))}
          />
        </Card>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card title={data.personal && agents.length <= 1 ? o.myPerformance : o.agentPerformance}>
            {agents.length === 0 ? (
              <Empty>{o.noData}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{o.person}</Th>
                    <Th className="text-end">{o.leads}</Th>
                    <Th className="text-end">{o.converted}</Th>
                    <Th className="text-end">{o.openConversations}</Th>
                    <Th className="text-end">{o.replies}</Th>
                    <Th className="text-end">{o.overdue}</Th>
                  </tr>
                </thead>
                <tbody>
                  {agents.map((a) => (
                    <tr key={a.id}>
                      <Td>
                        <div className="font-medium text-zinc-900">{a.fullName}</div>
                        <div className="text-xs text-zinc-500">{m.enums.userRole[a.role]}</div>
                      </Td>
                      <Td className="text-end tabular-nums">{num(a.leads)}</Td>
                      <Td className="text-end tabular-nums">{num(a.converted)}</Td>
                      <Td className="text-end tabular-nums">{num(a.openConversations)}</Td>
                      <Td className="text-end tabular-nums">{num(a.replies)}</Td>
                      <Td className="text-end tabular-nums">{a.overdue > 0 ? <Badge tone="amber">{num(a.overdue)}</Badge> : num(0)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
        {canApprove ? (
          <Card title={o.pendingApprovals} actions={<Link href={`${base}/approvals`} className="text-sm text-zinc-600 hover:text-zinc-900">{o.viewAll}</Link>}>
            {approvals.length === 0 ? (
              <Empty>{o.noApprovals}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {approvals.slice(0, 6).map((a) => (
                  <li key={a.id} className="py-2.5">
                    <div className="flex items-center gap-2">
                      <Badge>{mk.enums.approvalKind[a.kind]}</Badge>
                      <Link href={`${base}/approvals`} className="truncate text-sm font-medium text-zinc-900 hover:underline">{a.summary}</Link>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500">{fmt(mk.approvals.requestedBy, { name: a.requesterName, date: formatDateTime(a.requestedAt, locale) })}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
        <Card title={o.recentActivity} className={canApprove ? "xl:col-span-3" : undefined}>
          {activity.length === 0 ? (
            <Empty>{o.noActivity}</Empty>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {activity.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-2 text-sm">
                  <span className="w-36 shrink-0 text-xs text-zinc-500">{formatDateTime(a.createdAt, locale)}</span>
                  <Badge>{mk.entity[a.entityType as keyof typeof mk.entity] ?? a.entityType}</Badge>
                  {a.platform ? <PlatformTag platform={a.platform} m={m} iconOnly /> : null}
                  <Link href={entityHref(base, a.entityType, a.entityId)} className="font-medium text-zinc-900 hover:underline">
                    {a.subject ?? "—"}
                  </Link>
                  <span className="text-zinc-600">
                    {a.actorName ?? mk.system} · {activityText(m, a.action)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function entityHref(base: string, type: string, id: string) {
  switch (type) {
    case "lead":
      return `${base}/leads/${id}`;
    case "conversation":
      return `${base}/inbox?c=${id}`;
    case "post":
      return `${base}/posts/${id}`;
    default:
      return `${base}/campaigns/${id}`;
  }
}

function monthFormatter(locale: Locale) {
  const f = new Intl.DateTimeFormat(intlLocale(locale), { month: "short", timeZone: "UTC" });
  return (month: string) => f.format(new Date(`${month}-01T00:00:00Z`));
}
