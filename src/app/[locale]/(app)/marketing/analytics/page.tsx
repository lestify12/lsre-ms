import Link from "next/link";
import { BarList, ColumnChart } from "@/components/charts";
import { Alert, Badge, Card, Empty, NoAccess, PageHeader, Stat, StatGroup, Table, Td, Th } from "@/components/ui";
import { intlLocale, type Locale } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { SocialPlatform } from "@/lib/db-types";
import { formatAed, formatNumber } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { adAnalytics, PERIODS, type Period } from "@/lib/services/marketing/analytics";
import { campaignOptions } from "@/lib/services/marketing/content";
import { campaignTone } from "@/lib/tones";
import { PeriodTabs, PlatformTag } from "../_ui";

const PLATFORMS: SocialPlatform[] = ["instagram", "facebook", "whatsapp"];

function monthFormatter(locale: Locale) {
  const f = new Intl.DateTimeFormat(intlLocale(locale), { month: "short", year: "2-digit", timeZone: "UTC" });
  return (month: string) => f.format(new Date(`${month}-01T00:00:00Z`));
}

export default async function AdAnalyticsPage({ searchParams }: PageProps<"/[locale]/marketing/analytics">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewMarketingAnalytics")) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.analytics;
  const sp = await searchParams;
  const raw = searchParam(sp, "period");
  const period: Period = raw && raw in PERIODS ? (raw as Period) : "90d";
  const pRaw = searchParam(sp, "platform");
  const platform = PLATFORMS.includes(pRaw as SocialPlatform) ? (pRaw as SocialPlatform) : undefined;
  const cRaw = searchParam(sp, "campaign");
  const campaignId = cRaw && /^[0-9a-f-]{36}$/i.test(cRaw) ? cRaw : undefined;
  const [data, campaigns] = await Promise.all([adAnalytics(user, { period, platform, campaignId }), campaignOptions()]);
  const base = `/${locale}/marketing/analytics`;
  const extra = `${platform ? `&platform=${platform}` : ""}${campaignId ? `&campaign=${campaignId}` : ""}`;
  const num = (v: number | null) => (v === null ? "—" : formatNumber(v, locale, 0));
  const aed = (v: number | null) => (v === null ? "—" : formatAed(v, locale, 0));
  const pct = (v: number | null) => (v === null ? "—" : `${formatNumber(v, locale, 1)}%`);
  const ratio = (v: number | null) => (v === null ? "—" : `${formatNumber(v, locale, 1)}×`);
  const month = monthFormatter(locale);
  const x = data.totals;
  const empty = x.impressions === 0 && x.spend === 0;

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} badges={data.isDemo ? <Badge tone="blue">{mk.demoData}</Badge> : null} />
      {data.isDemo ? (
        <div className="mb-4">
          <Alert tone="blue">
            <strong>{t.demoTitle}.</strong> {t.demoBody}
          </Alert>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <PeriodTabs base={base} period={period} m={m} extra={extra} />
        <form action={base} className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="period" value={period} />
          <select name="platform" defaultValue={platform ?? ""} aria-label={t.platform} className="h-9 rounded-md border border-zinc-300 bg-white px-2">
            <option value="">{t.anyPlatform}</option>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>{mk.platform[p]}</option>
            ))}
          </select>
          <select name="campaign" defaultValue={campaignId ?? ""} aria-label={t.campaign} className="h-9 max-w-64 rounded-md border border-zinc-300 bg-white px-2">
            <option value="">{t.anyCampaign}</option>
            {data.byCampaign
              .map((c) => ({ id: c.id, label: `${c.reference} · ${c.name}` }))
              .concat(campaigns.filter((c) => !data.byCampaign.some((b) => b.id === c.id)).map((c) => ({ id: c.id, label: `${c.reference} · ${c.name}` })))
              .map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
          </select>
          <button type="submit" className="h-9 rounded-md bg-zinc-900 px-3 font-medium text-white">{mk.filter}</button>
          {platform || campaignId ? <Link href={`${base}?period=${period}`} className="flex h-9 items-center rounded-md px-3 text-zinc-600 hover:bg-zinc-100">{mk.clear}</Link> : null}
        </form>
      </div>

      {empty ? (
        <Card>
          <Empty>{t.empty}</Empty>
        </Card>
      ) : (
        <>
          <div className="grid items-start gap-4 xl:grid-cols-[3fr_4fr_3fr]">
            <StatGroup title={t.groupReach}>
              <Stat label={t.impressions} value={num(x.impressions)} />
              <Stat label={t.reach} value={num(x.reach)} />
              <Stat label={t.clicks} value={num(x.clicks)} />
            </StatGroup>
            <StatGroup title={t.groupLeads}>
              <Stat label={t.leads} value={num(x.leads)} />
              <Stat label={t.spend} value={aed(x.spend)} />
              <Stat label={t.costPerLead} value={aed(x.costPerLead)} />
              <Stat label={t.conversionRate} value={pct(x.conversionRate)} note={t.conversionNote} />
            </StatGroup>
            <StatGroup title={t.groupResults}>
              <Stat label={t.dealsWon} value={num(x.dealsWon)} note={t.dealsNote} />
              <Stat label={t.commission} value={aed(x.commission)} note={t.commissionNote} />
              <Stat label={t.roas} value={ratio(x.roas)} note={t.roasNote} />
            </StatGroup>
          </div>

          <div className="mt-6 grid gap-4 xl:grid-cols-2">
            <Card title={t.monthlySpend}>
              <ColumnChart
                locale={locale}
                title={t.monthlySpend}
                tableLabel={mk.overview.tableView}
                columnLabel={t.month}
                valueLabel={t.spend}
                data={data.byMonth.map((r) => ({ key: r.month, label: month(r.month), value: r.spend, display: aed(r.spend) }))}
              />
            </Card>
            <Card title={t.leadTrend}>
              <ColumnChart
                locale={locale}
                title={t.leadTrend}
                tableLabel={mk.overview.tableView}
                columnLabel={t.month}
                valueLabel={t.leads}
                data={data.byMonth.map((r) => ({ key: r.month, label: month(r.month), value: r.leads, display: num(r.leads) }))}
              />
            </Card>
          </div>

          <div className="mt-6 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card title={t.platformPerformance}>
              <Table>
                <thead>
                  <tr>
                    <Th>{t.platform}</Th>
                    <Th className="text-end">{t.impressions}</Th>
                    <Th className="text-end">{t.clicks}</Th>
                    <Th className="text-end">{t.leads}</Th>
                    <Th className="text-end">{t.spend}</Th>
                    <Th className="text-end">{t.costPerLead}</Th>
                    <Th className="text-end">{t.conversionRate}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.byPlatform.map((r) => (
                    <tr key={r.platform}>
                      <Td><PlatformTag platform={r.platform} m={m} /></Td>
                      <Td className="text-end tabular-nums">{num(r.impressions)}</Td>
                      <Td className="text-end tabular-nums">{num(r.clicks)}</Td>
                      <Td className="text-end tabular-nums">{num(r.leads)}</Td>
                      <Td className="text-end tabular-nums">{aed(r.spend)}</Td>
                      <Td className="text-end tabular-nums">{aed(r.costPerLead)}</Td>
                      <Td className="text-end tabular-nums">{pct(r.conversionRate)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
            <Card title={t.campaignComparison}>
              <BarList title={t.campaignComparison} data={data.byCampaign.map((c) => ({ key: c.id, label: c.name, value: c.leads, display: num(c.leads) }))} />
            </Card>
          </div>

          <div className="mt-6">
            <Card title={t.campaignTable}>
              <Table>
                <thead>
                  <tr>
                    <Th>{t.campaign}</Th>
                    <Th className="text-end">{t.impressions}</Th>
                    <Th className="text-end">{t.clicks}</Th>
                    <Th className="text-end">{t.leads}</Th>
                    <Th className="text-end">{t.spend}</Th>
                    <Th className="text-end">{t.costPerLead}</Th>
                    <Th className="text-end">{t.conversionRate}</Th>
                    <Th className="text-end">{t.dealsWon}</Th>
                    <Th className="text-end">{t.commission}</Th>
                    <Th className="text-end">{t.roas}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.byCampaign.map((c) => (
                    <tr key={c.id}>
                      <Td>
                        <Link href={`/${locale}/marketing/campaigns/${c.id}`} className="font-medium text-zinc-900 hover:underline">{c.name}</Link>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                          {c.reference} <Badge tone={campaignTone(c.status)}>{mk.enums.campaignStatus[c.status]}</Badge>
                        </div>
                      </Td>
                      <Td className="text-end tabular-nums">{num(c.impressions)}</Td>
                      <Td className="text-end tabular-nums">{num(c.clicks)}</Td>
                      <Td className="text-end tabular-nums">{num(c.leads)}</Td>
                      <Td className="text-end tabular-nums">{aed(c.spend)}</Td>
                      <Td className="text-end tabular-nums">{aed(c.costPerLead)}</Td>
                      <Td className="text-end tabular-nums">{pct(c.conversionRate)}</Td>
                      <Td className="text-end tabular-nums">{num(c.dealsWon)}</Td>
                      <Td className="text-end tabular-nums">{aed(c.commission)}</Td>
                      <Td className="text-end tabular-nums">{ratio(c.roas)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
