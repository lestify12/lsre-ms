import type { ReactNode } from "react";
import { BarList, ColumnChart, type ColumnDatum } from "@/components/charts";
import { Card, Empty, NoAccess, PageHeader, Stat } from "@/components/ui";
import { fmt, intlLocale, type Locale } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAed, formatNumber, formatPct, todayInDubai } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import {
  analyticsScope,
  closedBySource,
  developerCommissionForecast,
  leadFunnel,
  monthlyTrend,
  timeToClose,
} from "@/lib/services/analytics";
import { listTeams } from "@/lib/services/users";

export default async function AnalyticsPage({ searchParams }: PageProps<"/[locale]/analytics">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewAnalytics")) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const today = todayInDubai();
  const teams = user.role === "sales_manager" ? [] : await listTeams();
  const teamParam = searchParam(sp, "team");
  const scope = analyticsScope(user, teams.some((t) => t.id === teamParam) ? teamParam : null);
  const [trend, funnel, closing, sources, forecast] = await Promise.all([
    monthlyTrend(scope, today),
    leadFunnel(scope, today),
    timeToClose(scope, today),
    closedBySource(scope, today),
    developerCommissionForecast(scope, today),
  ]);

  const monthLabel = monthFormatter(locale);
  const aed = (v: number) => formatAed(v, locale, 0);
  const num = (v: number) => formatNumber(v, locale, 0);
  const series = (pick: (p: (typeof trend)[number]) => number, show: (v: number) => string): ColumnDatum[] =>
    trend.map((p) => ({ key: p.month, label: monthLabel(p.month), value: pick(p), display: show(pick(p)) }));
  const total = (pick: (p: (typeof trend)[number]) => number) => trend.reduce((s, p) => s + pick(p), 0);
  const leadsTotal = funnel[0]?.count ?? 0;
  const chartProps = { locale, tableLabel: m.analytics.showTable, columnLabel: m.analytics.month };

  return (
    <>
      <PageHeader title={m.analytics.title} subtitle={m.analytics.subtitle} />
      {teams.length > 0 ? (
        <form className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
          <label className="grid gap-1">
            <span className="text-xs font-medium text-slate-600">{m.reports.team}</span>
            <select name="team" defaultValue={scope.teamId ?? ""} className="h-9 rounded-md border border-slate-300 px-2">
              <option value="">{m.common.all}</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="h-9 rounded-md border border-slate-300 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50">
            {m.common.filter}
          </button>
        </form>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Stat label={m.analytics.leads12} value={num(total((p) => p.leads))} />
        <Stat label={m.analytics.closed12} value={num(total((p) => p.dealsClosed))} />
        <Stat label={m.analytics.closedValue12} value={aed(total((p) => p.closedValue))} />
        <Stat label={m.analytics.received12} value={aed(total((p) => p.commissionReceived))} />
        <Stat label={m.analytics.devDueNow} value={aed(forecast.dueNow)} tone={forecast.dueNow > 0 ? "amber" : undefined} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Panel title={m.analytics.leadsPerMonth}>
          <ColumnChart {...chartProps} title={m.analytics.leadsPerMonth} valueLabel={m.analytics.leads} data={series((p) => p.leads, num)} />
        </Panel>
        <Panel title={m.analytics.closedPerMonth}>
          <ColumnChart {...chartProps} title={m.analytics.closedPerMonth} valueLabel={m.analytics.deals} data={series((p) => p.dealsClosed, num)} />
        </Panel>
        <Panel title={m.analytics.receivedPerMonth}>
          <ColumnChart {...chartProps} title={m.analytics.receivedPerMonth} valueLabel={m.analytics.amount} data={series((p) => p.commissionReceived, aed)} />
        </Panel>

        <Panel title={m.analytics.funnel} hint={m.analytics.funnelHint} wide>
          {leadsTotal === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <BarList
              title={m.analytics.funnel}
              data={funnel.map((f, i) => ({
                key: f.step,
                label: m.analytics.steps[f.step],
                value: f.count,
                display: num(f.count),
                note:
                  i === 0
                    ? undefined
                    : fmt(m.analytics.ofLeads, { pct: formatPct(leadsTotal ? (f.count / leadsTotal) * 100 : 0, locale) }),
              }))}
            />
          )}
        </Panel>

        <Panel title={m.analytics.timeToClose} hint={m.analytics.timeToCloseHint}>
          {closing.length === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <dl className="grid grid-cols-2 gap-4">
              {closing.map((c) => (
                <div key={c.dealType}>
                  <dt className="text-xs text-slate-500">{m.enums.dealType[c.dealType as keyof typeof m.enums.dealType]}</dt>
                  <dd className="text-2xl font-semibold text-slate-900">{fmt(m.analytics.days, { n: c.medianDays ?? "—" })}</dd>
                  <dd className="text-xs text-slate-500">{fmt(m.analytics.fromDeals, { n: c.deals })}</dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>

        <Panel title={m.analytics.forecast} hint={m.analytics.forecastHint} wide>
          <ColumnChart
            {...chartProps}
            title={m.analytics.forecast}
            valueLabel={m.analytics.amount}
            data={forecast.months.map((f) => ({ key: f.month, label: monthLabel(f.month), value: f.amount, display: f.deals ? `${aed(f.amount)} · ${fmt(m.analytics.fromDeals, { n: f.deals })}` : aed(f.amount) }))}
          />
          <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            <Figure label={m.analytics.devDueNow} value={aed(forecast.dueNow)} />
            <Figure label={m.analytics.later} value={aed(forecast.later)} />
            <Figure label={m.analytics.unscheduled} value={aed(forecast.unscheduled)} />
          </dl>
        </Panel>

        <Panel title={m.analytics.bySource} hint={m.analytics.bySourceHint}>
          {sources.length === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <BarList
              title={m.analytics.bySource}
              data={sources.map((s) => ({
                key: s.source,
                label: s.source === "none" ? m.analytics.noLead : m.enums.leadSource[s.source as keyof typeof m.enums.leadSource] ?? s.source,
                value: Number(s.value),
                display: aed(Number(s.value)),
                note: fmt(m.analytics.fromDeals, { n: s.deals }),
              }))}
            />
          )}
        </Panel>
      </div>
    </>
  );
}

function monthFormatter(locale: Locale) {
  const f = new Intl.DateTimeFormat(intlLocale(locale), { month: "short", timeZone: "UTC" });
  return (month: string) => f.format(new Date(`${month}-01T00:00:00Z`));
}

function Panel({ title, hint, wide, children }: { title: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? "xl:col-span-2" : undefined}>
      <Card title={title}>
        {hint ? <p className="mb-3 text-xs text-slate-500">{hint}</p> : null}
        {children}
      </Card>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-900">{value}</dd>
    </div>
  );
}
