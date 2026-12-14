import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { Pager } from "@/components/pager";
import { Avatar, Badge, Card, Empty, LinkButton, PageHeader, Stat, StatGroup, Table, Td, Th, cn } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { DealType, LeadSource } from "@/lib/db-types";
import { formatAed, formatAedCompact, formatDay, formatNumber } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listDeals, type DealListView } from "@/lib/services/deals";
import { listPipeline, pipelineOverview, PIPELINE_COLUMNS, type PipelineCard, type PipelineColumn } from "@/lib/services/pipeline";
import { dealTone } from "@/lib/tones";

const COLUMN_STYLE: Record<PipelineColumn, { top: string; dot: string }> = {
  early: { top: "border-t-violet-400", dot: "bg-violet-500" },
  offer: { top: "border-t-amber-400", dot: "bg-amber-500" },
  contract: { top: "border-t-sky-400", dot: "bg-sky-500" },
  approvals: { top: "border-t-rose-400", dot: "bg-rose-500" },
  completion: { top: "border-t-emerald-400", dot: "bg-emerald-500" },
};

export default async function DealsPage({ searchParams }: PageProps<"/[locale]/deals">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const rawView = searchParam(sp, "view");
  const view: DealListView = rawView === "closed" || rawView === "lost" ? rawView : "open";
  const layout = view === "open" && searchParam(sp, "layout") !== "list" ? "board" : "list";
  const rawType = searchParam(sp, "type");
  const type: DealType | undefined = rawType === "secondary" || rawType === "offplan" ? rawType : undefined;
  const q = searchParam(sp, "q");
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const base = `/${locale}/deals`;
  const href = (params: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(
      Object.entries({ view, layout: layout === "list" && view === "open" ? "list" : undefined, type, q, ...params }).filter(([, v]) => v) as [string, string][],
    )}`;
  const views: [DealListView, string][] = [["open", m.deals.openDeals], ["closed", m.deals.closedDeals], ["lost", m.deals.lostDeals]];

  const [overview, board, list] = await Promise.all([
    pipelineOverview(user),
    layout === "board" ? listPipeline(user, { type, q }) : null,
    layout === "list" ? listDeals(user, { view, type, q, page }) : null,
  ]);

  return (
    <>
      <PageHeader
        title={m.pipeline.title}
        actions={
          can(user, "manageDeals") ? (
            <>
              <LinkButton href={`/${locale}/listings?status=active`} variant="secondary">
                <Icon name="plus" /> {m.deals.newSecondary}
              </LinkButton>
              <LinkButton href={`${base}/new?type=offplan`}>
                <Icon name="plus" /> {m.deals.newOffplan}
              </LinkButton>
            </>
          ) : null
        }
      />

      <div className="mb-6 grid gap-3 lg:grid-cols-3">
        <StatGroup title={m.pipeline.value} hint={m.pipeline.valueHint}>
          <Stat label={m.pipeline.openValue} value={formatAedCompact(overview.pipelineValue, locale)} note={fmt(m.pipeline.openCount, { n: formatNumber(overview.openCount, locale) })} />
          <Stat label={m.pipeline.commission} value={formatAedCompact(overview.expectedCommission, locale)} note={m.pipeline.commissionNote} />
        </StatGroup>
        <StatGroup title={m.pipeline.activity} hint={m.pipeline.activityHint}>
          <Stat label={m.pipeline.viewings} value={formatNumber(overview.viewings.current, locale)} delta={monthDelta(overview.viewings.change, m, locale)} />
          <Stat label={m.pipeline.offers} value={formatNumber(overview.offers.current, locale)} delta={monthDelta(overview.offers.change, m, locale)} />
        </StatGroup>
        <StatGroup title={m.pipeline.speed} hint={m.pipeline.speedHint}>
          <Stat
            label={m.pipeline.medianDays}
            value={overview.medianDaysToClose === null ? "—" : formatNumber(overview.medianDaysToClose, locale)}
            note={overview.finishedCount ? m.pipeline.last12 : m.pipeline.noneYet}
          />
          <Stat
            label={m.pipeline.winRate}
            value={overview.winRate === null ? "—" : `${formatNumber(overview.winRate, locale)}%`}
            note={overview.finishedCount ? m.pipeline.last12 : m.pipeline.noneYet}
          />
        </StatGroup>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex gap-0.5 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-sm" aria-label={m.deals.stage}>
            {views.map(([v, label]) => (
              <Link
                key={v}
                href={href({ view: v, layout: undefined, page: undefined })}
                aria-current={v === view ? "page" : undefined}
                className={cn("rounded-md px-3 py-1.5 font-medium", v === view ? "bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200" : "text-zinc-500 hover:text-zinc-900")}
              >
                {label}
              </Link>
            ))}
          </nav>
          {view === "open" ? (
            <nav className="flex gap-0.5 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
              <LayoutLink href={href({ layout: undefined, page: undefined })} active={layout === "board"} icon="board" label={m.pipeline.board} />
              <LayoutLink href={href({ layout: "list", page: undefined })} active={layout === "list"} icon="list" label={m.pipeline.list} />
            </nav>
          ) : null}
        </div>
        <form action={base} className="flex flex-wrap gap-2">
          <input type="hidden" name="view" value={view} />
          {layout === "list" && view === "open" ? <input type="hidden" name="layout" value="list" /> : null}
          <div className="relative">
            <Icon name="search" className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
            <input
              name="q"
              defaultValue={q ?? ""}
              placeholder={m.deals.searchPlaceholder}
              aria-label={m.common.search}
              className="h-9 w-60 rounded-lg border border-zinc-200 bg-white ps-8 pe-3 text-sm placeholder:text-zinc-400"
            />
          </div>
          <select name="type" defaultValue={type ?? ""} aria-label={m.deals.dealType} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm">
            <option value="">{m.common.all}</option>
            {Object.entries(m.enums.dealType).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50">{m.common.filter}</button>
        </form>
      </div>

      {board ? (
        <>
          {board.truncated ? <p className="mb-3 text-sm text-amber-700">{m.pipeline.truncated}</p> : null}
          <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <div className="flex min-w-max items-start gap-3">
              {PIPELINE_COLUMNS.map((column) => (
                <section
                  key={column}
                  aria-label={m.pipeline.columns[column]}
                  className={cn("w-80 shrink-0 rounded-2xl border border-t-2 border-zinc-200 bg-zinc-50 p-2", COLUMN_STYLE[column].top)}
                >
                  <h2 className="flex items-center gap-2 px-2 pt-1 pb-2.5 text-sm font-semibold text-zinc-900">
                    <span className={cn("size-2 rounded-full", COLUMN_STYLE[column].dot)} aria-hidden />
                    {m.pipeline.columns[column]}
                    <span className="font-normal text-zinc-400 tabular-nums">{formatNumber(board.columns[column].length, locale)}</span>
                  </h2>
                  <div className="space-y-2">
                    {board.columns[column].length === 0 ? (
                      <p className="rounded-xl border border-dashed border-zinc-200 py-6 text-center text-xs text-zinc-400">{m.pipeline.noDeals}</p>
                    ) : (
                      board.columns[column].map((deal) => <DealCard key={deal.id} deal={deal} href={`${base}/${deal.id}`} m={m} locale={locale} />)
                    )}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </>
      ) : list ? (
        <Card className="overflow-hidden [&>div]:p-0">
          {list.rows.length === 0 ? (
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
                {list.rows.map((d) => (
                  <tr key={d.id} className="hover:bg-zinc-50">
                    <Td>
                      <Link href={`${base}/${d.id}`} className="font-medium text-zinc-900 hover:underline" dir="ltr">
                        {d.reference}
                      </Link>
                      <div className="text-xs text-zinc-500">{m.enums.dealType[d.dealType]}</div>
                    </Td>
                    <Td>{d.subject}</Td>
                    <Td>{d.buyers ?? "—"}</Td>
                    <Td className="tabular-nums">{d.agreedPrice ? formatAed(d.agreedPrice, locale) : "—"}</Td>
                    <Td>
                      <Badge tone={dealTone(d.stage)}>{m.enums.dealStage[d.stage]}</Badge>
                    </Td>
                    <Td>{d.agentName ?? "—"}</Td>
                    <Td>{d.expectedCloseDate ? formatDay(d.expectedCloseDate, locale) : "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <div className="px-4 pb-3">
            <Pager page={page} hasMore={list.hasMore} href={(p) => href({ page: String(p) })} labels={m.common} />
          </div>
        </Card>
      ) : null}
    </>
  );
}

function monthDelta(change: number | null, m: Messages, locale: Locale) {
  if (change === null) return { text: m.pipeline.noLastMonth, direction: "flat" as const };
  return {
    text: fmt(m.pipeline.vsLastMonth, { pct: formatNumber(Math.abs(change), locale) }),
    direction: change > 0 ? ("up" as const) : change < 0 ? ("down" as const) : ("flat" as const),
  };
}

function LayoutLink({ href, active, icon, label }: { href: string; active: boolean; icon: IconName; label: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={label}
      className={cn("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium", active ? "bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200" : "text-zinc-500 hover:text-zinc-900")}
    >
      <Icon name={icon} className="size-4" />
      {label}
    </Link>
  );
}

function MetaRow({ icon, label, value }: { icon: IconName; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <Icon name={icon} className="size-3.5 shrink-0 text-zinc-400" />
      <span className="text-zinc-500">{label}</span>
      <span className="ms-auto min-w-0 truncate text-end text-zinc-800">{value}</span>
    </div>
  );
}

function DealCard({ deal, href, m, locale }: { deal: PipelineCard; href: string; m: Messages; locale: Locale }) {
  return (
    <Link href={href} className="group block rounded-xl border border-zinc-200 bg-white p-3 transition-shadow hover:border-zinc-300 hover:shadow-sm">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="text-xs text-zinc-500 tabular-nums" dir="ltr">
          #{deal.reference}
        </span>
        <Badge tone={deal.dealType === "offplan" ? "blue" : "gray"}>{m.enums.dealType[deal.dealType]}</Badge>
      </div>
      {deal.photoId ? (
        // eslint-disable-next-line @next/next/no-img-element -- served from our own route, sizes vary
        <img src={`/api/media/${deal.photoId}`} alt="" loading="lazy" className="mb-3 aspect-[16/9] w-full rounded-lg bg-zinc-100 object-cover" />
      ) : (
        <div className="mb-3 grid aspect-[16/9] w-full place-items-center rounded-lg bg-[repeating-linear-gradient(135deg,var(--color-zinc-50)_0_8px,var(--color-zinc-100)_8px_9px)] text-zinc-300">
          <Icon name={deal.dealType === "offplan" ? "projects" : "building"} className="size-8" />
        </div>
      )}
      <div className="truncate text-sm text-zinc-700 group-hover:text-zinc-900">{deal.subject}</div>
      <div className="mt-0.5 text-lg font-semibold tracking-tight text-zinc-900 tabular-nums">
        {deal.agreedPrice ? formatAed(deal.agreedPrice, locale) : <span className="text-sm font-normal text-zinc-400">{m.pipeline.noPrice}</span>}
      </div>
      <div className="mt-2.5 space-y-1.5">
        <MetaRow icon="calendar" label={m.enums.dealStage[deal.stage]} value={fmt(m.pipeline.since, { date: formatDay(deal.stageSince.toISOString().slice(0, 10), locale) })} />
        <MetaRow icon="user" label={m.pipeline.client} value={deal.buyers ?? <span className="text-zinc-400">{m.pipeline.noClient}</span>} />
        {deal.source ? <MetaRow icon="source" label={m.pipeline.source} value={m.enums.leadSource[deal.source as LeadSource]} /> : null}
      </div>
      <div className="mt-3 flex items-center gap-3 border-t border-zinc-100 pt-2.5 text-xs text-zinc-500">
        <span className="flex -space-x-1.5 rtl:space-x-reverse">
          {deal.agents.slice(0, 3).map((name) => (
            <Avatar key={name} name={name} />
          ))}
          {deal.agents.length > 3 ? <Avatar name={`+ ${deal.agents.length - 3}`} /> : null}
        </span>
        <span className="ms-auto flex items-center gap-1" title={fmt(m.pipeline.activities, { n: deal.activities })}>
          <Icon name="chat" className="size-3.5" />
          {formatNumber(deal.activities, locale)}
        </span>
        <span className="flex items-center gap-1" title={fmt(m.pipeline.documents, { n: deal.documents })}>
          <Icon name="file" className="size-3.5" />
          {formatNumber(deal.documents, locale)}
        </span>
      </div>
    </Link>
  );
}
