import Link from "next/link";
import { Pager } from "@/components/pager";
import { Badge, Card, Empty, LinkButton, PageHeader, Table, Td, Th, cn } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { DealType } from "@/lib/db-types";
import { formatAed, formatDay } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listDeals, type DealListView } from "@/lib/services/deals";
import { dealTone } from "@/lib/tones";

export default async function DealsPage({ searchParams }: PageProps<"/[locale]/deals">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const rawView = searchParam(sp, "view");
  const view: DealListView = rawView === "closed" || rawView === "lost" ? rawView : "open";
  const rawType = searchParam(sp, "type");
  const type: DealType | undefined = rawType === "secondary" || rawType === "offplan" ? rawType : undefined;
  const q = searchParam(sp, "q");
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const { rows, hasMore } = await listDeals(user, { view, type, q, page });
  const base = `/${locale}/deals`;
  const href = (params: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ view, type, q, ...params }).filter(([, v]) => v) as [string, string][])}`;
  const views: [DealListView, string][] = [["open", m.deals.openDeals], ["closed", m.deals.closedDeals], ["lost", m.deals.lostDeals]];

  return (
    <>
      <PageHeader
        title={m.deals.title}
        actions={
          can(user, "manageDeals") ? (
            <>
              <LinkButton href={`/${locale}/listings?status=active`} variant="secondary">{m.deals.newSecondary}</LinkButton>
              <LinkButton href={`${base}/new?type=offplan`}>{m.deals.newOffplan}</LinkButton>
            </>
          ) : null
        }
      />
      <Card>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <nav className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
            {views.map(([v, label]) => (
              <Link key={v} href={href({ view: v, page: undefined })} className={cn("rounded-md px-3 py-1.5 font-medium", v === view ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900")}>
                {label}
              </Link>
            ))}
          </nav>
          <form action={base} className="flex flex-wrap gap-2">
            <input type="hidden" name="view" value={view} />
            <input name="q" defaultValue={q ?? ""} placeholder={m.deals.searchPlaceholder} aria-label={m.common.search} className="h-9 w-56 rounded-md border border-slate-300 px-3 text-sm" />
            <select name="type" defaultValue={type ?? ""} aria-label={m.deals.dealType} className="h-9 rounded-md border border-slate-300 px-2 text-sm">
              <option value="">{m.common.all}</option>
              {Object.entries(m.enums.dealType).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm">{m.common.filter}</button>
          </form>
        </div>
        {rows.length === 0 ? (
          <Empty>{m.common.noResults}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{m.common.reference}</Th>
                <Th>{m.deals.property}</Th>
                <Th>{m.deals.buyer}</Th>
                <Th>{m.deals.value}</Th>
                <Th>{m.deals.stage}</Th>
                <Th>{m.deals.agents}</Th>
                <Th>{m.deals.expectedClose}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <Td>
                    <Link href={`${base}/${d.id}`} className="font-medium text-teal-700 hover:underline" dir="ltr">{d.reference}</Link>
                    <div className="text-xs text-slate-500">{m.enums.dealType[d.dealType]}</div>
                  </Td>
                  <Td>{d.subject}</Td>
                  <Td>{d.buyers ?? "—"}</Td>
                  <Td>{d.agreedPrice ? formatAed(d.agreedPrice, locale) : "—"}</Td>
                  <Td><Badge tone={dealTone(d.stage)}>{m.enums.dealStage[d.stage]}</Badge></Td>
                  <Td>{d.agentName ?? "—"}</Td>
                  <Td>{d.expectedCloseDate ? formatDay(d.expectedCloseDate, locale) : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pager page={page} hasMore={hasMore} href={(p) => href({ page: String(p) })} labels={m.common} />
      </Card>
    </>
  );
}
