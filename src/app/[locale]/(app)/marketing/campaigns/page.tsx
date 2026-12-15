import Link from "next/link";
import { Badge, Card, Empty, LinkButton, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { CampaignObjective, CampaignStatus } from "@/lib/db-types";
import { formatAed, formatDay, formatNumber } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { CAMPAIGN_OBJECTIVES, CAMPAIGN_STATUSES, listCampaigns } from "@/lib/services/marketing/campaigns";
import { canViewContent } from "@/lib/services/marketing/content";
import { campaignTone } from "@/lib/tones";
import { Tabs } from "../_ui";

export default async function CampaignsPage({ searchParams }: PageProps<"/[locale]/marketing/campaigns">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!canViewContent(user)) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.campaigns;
  const sp = await searchParams;
  const statusRaw = searchParam(sp, "status");
  const status = CAMPAIGN_STATUSES.includes(statusRaw as CampaignStatus) ? (statusRaw as CampaignStatus) : undefined;
  const objRaw = searchParam(sp, "objective");
  const objective = CAMPAIGN_OBJECTIVES.includes(objRaw as CampaignObjective) ? (objRaw as CampaignObjective) : undefined;
  const q = searchParam(sp, "q");
  const rows = await listCampaigns(user, { status, objective, q });
  const base = `/${locale}/marketing/campaigns`;
  const qs = (st?: string) => {
    const p = new URLSearchParams();
    if (st) p.set("status", st);
    if (objective) p.set("objective", objective);
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} actions={can(user, "manageMarketingContent") ? <LinkButton href={`${base}/new`}>{t.new}</LinkButton> : null} />
      <div className="mb-3 overflow-x-auto">
        <Tabs
          label={t.status}
          items={[{ href: qs(), label: mk.all, active: !status }, ...CAMPAIGN_STATUSES.map((s) => ({ href: qs(s), label: mk.enums.campaignStatus[s], active: s === status }))]}
        />
      </div>
      <form action={base} className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <input name="q" defaultValue={q ?? ""} placeholder={t.searchPlaceholder} aria-label={mk.search} className="h-9 w-72 max-w-full rounded-md border border-zinc-300 bg-white px-2" />
        <select name="objective" defaultValue={objective ?? ""} aria-label={t.objective} className="h-9 rounded-md border border-zinc-300 bg-white px-2">
          <option value="">{t.anyObjective}</option>
          {CAMPAIGN_OBJECTIVES.map((o) => (
            <option key={o} value={o}>{mk.enums.objective[o]}</option>
          ))}
        </select>
        <button type="submit" className="h-9 rounded-md bg-zinc-900 px-3 font-medium text-white">{mk.filter}</button>
        {q || objective ? <Link href={status ? `${base}?status=${status}` : base} className="flex h-9 items-center rounded-md px-3 text-zinc-600 hover:bg-zinc-100">{mk.clear}</Link> : null}
      </form>
      <Card>
        {rows.length === 0 ? (
          <Empty>{t.empty}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.reference}</Th>
                <Th>{t.name}</Th>
                <Th>{t.objective}</Th>
                <Th>{t.platform}</Th>
                <Th>{t.status}</Th>
                <Th className="text-end">{t.budget}</Th>
                <Th>{t.dates}</Th>
                <Th className="text-end">{t.spend}</Th>
                <Th className="text-end">{t.leads}</Th>
                <Th>{t.createdBy}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-zinc-50">
                  <Td className="whitespace-nowrap"><Link href={`${base}/${c.id}`} className="font-medium hover:underline">{c.reference}</Link></Td>
                  <Td><Link href={`${base}/${c.id}`} className="font-medium text-zinc-900 hover:underline">{c.name}</Link></Td>
                  <Td className="text-xs">{mk.enums.objective[c.objective]}</Td>
                  <Td className="text-xs">{mk.enums.campaignPlatform[c.platform]}</Td>
                  <Td><Badge tone={campaignTone(c.status)}>{mk.enums.campaignStatus[c.status]}</Badge></Td>
                  <Td className="text-end whitespace-nowrap tabular-nums">
                    {formatAed(c.totalBudget, locale)}
                    <div className="text-xs text-zinc-500">{fmt(t.daily, { amount: formatAed(c.dailyBudget, locale) })}</div>
                  </Td>
                  <Td className="text-xs whitespace-nowrap">{formatDay(c.startDate, locale)} – {formatDay(c.endDate, locale)}</Td>
                  <Td className="text-end whitespace-nowrap tabular-nums">{Number(c.spend) > 0 ? formatAed(c.spend, locale, 0) : "—"}</Td>
                  <Td className="text-end tabular-nums">{formatNumber(c.leads, locale)}</Td>
                  <Td className="text-xs whitespace-nowrap">{c.createdByName}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
