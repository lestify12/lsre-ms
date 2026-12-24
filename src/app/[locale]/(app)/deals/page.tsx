import Link from "next/link";
import { Board, BoardColumn, COLUMN_ACCENTS, MetaRow, SearchInput, Segmented } from "@/components/board";
import { Icon } from "@/components/icons";
import { Pager } from "@/components/pager";
import { Avatar, Badge, Card, cn, Empty, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { DealType, LeadSource } from "@/lib/db-types";
import { formatAed, formatAedCompact, formatDay, formatNumber } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listDeals, type DealListView } from "@/lib/services/deals";
import { listPipeline, pipelineOverview, PIPELINE_COLUMNS, PROGRESS_STEPS, progressIndex, STUCK_DAYS, type PipelineCard } from "@/lib/services/pipeline";
import { dealTone } from "@/lib/tones";

export default async function DealsPage({ searchParams }: PageProps<"/[locale]/deals">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const rawView = searchParam(sp, "view");
  const view: DealListView = rawView === "closed" || rawView === "lost" ? rawView : "open";
  const rawLayout = searchParam(sp, "layout");
  const layout = view !== "open" || rawLayout === "list" ? "list" : rawLayout === "board" ? "board" : "progress";
  const rawType = searchParam(sp, "type");
  const type: DealType | undefined = rawType === "secondary" || rawType === "offplan" ? rawType : undefined;
  const q = searchParam(sp, "q");
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const base = `/${locale}/deals`;
  const href = (params: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(
      Object.entries({ view, layout: view === "open" && layout !== "progress" ? layout : undefined, type, q, ...params }).filter(([, v]) => v) as [string, string][],
    )}`;
  const views: [DealListView, string][] = [["open", m.deals.openDeals], ["closed", m.deals.closedDeals], ["lost", m.deals.lostDeals]];

  const [overview, board, list] = await Promise.all([
    pipelineOverview(user),
    layout !== "list" ? listPipeline(user, { type, q }) : null,
    layout === "list" ? listDeals(user, { view, type, q, page }) : null,
  ]);

  const now = new Date();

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

      <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div className="col-span-3 rounded-xl bg-brand-700 p-5 text-white lg:col-span-1">
          <div className="text-[11px] font-medium tracking-[0.14em] text-white/60 uppercase">{m.pipeline.expectedOpen}</div>
          <div className="mt-1.5 font-display text-3xl font-medium tabular-nums">{formatAedCompact(overview.expectedCommission, locale)}</div>
          <div className="mt-1 text-sm text-white/70">
            {fmt(m.pipeline.fromDeals, { n: formatNumber(overview.openCount, locale), value: formatAedCompact(overview.pipelineValue, locale) })}
          </div>
          <div className="mt-4 h-1.5 rounded-full bg-white/15" aria-hidden>
            <div
              className="h-1.5 rounded-full bg-white"
              style={{
                width: `${overview.receivedThisYear + overview.expectedCommission > 0 ? Math.round((overview.receivedThisYear / (overview.receivedThisYear + overview.expectedCommission)) * 100) : 0}%`,
              }}
            />
          </div>
          <div className="mt-1.5 text-xs text-white/60">{fmt(m.pipeline.receivedYear, { amount: formatAedCompact(overview.receivedThisYear, locale) })}</div>
        </div>
        <Figure label={m.pipeline.closingMonth} value={formatNumber(overview.closingCount, locale)} note={fmt(m.pipeline.closingNote, { amount: formatAedCompact(overview.closingCommission, locale) })} />
        <Figure
          label={m.pipeline.needAttention}
          value={formatNumber(overview.attentionCount, locale)}
          note={fmt(m.pipeline.attentionNote, { n: formatNumber(STUCK_DAYS, locale) })}
          alert={overview.attentionCount > 0}
        />
        <Figure
          label={m.pipeline.winRate}
          value={overview.winRate === null ? "—" : `${formatNumber(overview.winRate, locale)}%`}
          note={overview.finishedCount ? m.pipeline.last12 : m.pipeline.noneYet}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label={m.deals.stage} items={views.map(([v, label]) => ({ href: href({ view: v, layout: undefined, page: undefined }), label, active: v === view }))} />
          {view === "open" ? (
            <Segmented
              items={[
                { href: href({ layout: undefined, page: undefined }), label: m.pipeline.progress, icon: "list", active: layout === "progress" },
                { href: href({ layout: "board", page: undefined }), label: m.pipeline.board, icon: "board", active: layout === "board" },
                { href: href({ layout: "list", page: undefined }), label: m.pipeline.list, icon: "list", active: layout === "list" },
              ]}
            />
          ) : null}
        </div>
        <form action={base} className="flex flex-wrap gap-2">
          <input type="hidden" name="view" value={view} />
          {view === "open" && layout !== "progress" ? <input type="hidden" name="layout" value={layout} /> : null}
          <SearchInput defaultValue={q} placeholder={m.deals.searchPlaceholder} label={m.common.search} />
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

      {board && layout === "progress" ? (
        <ProgressRows rows={board.rows} base={base} m={m} locale={locale} now={now.getTime()} />
      ) : board ? (
        <>
          {board.truncated ? <p className="mb-3 text-sm text-amber-700">{m.pipeline.truncated}</p> : null}
          <Board>
            {PIPELINE_COLUMNS.map((column, i) => (
              <BoardColumn
                key={column}
                title={m.pipeline.columns[column]}
                count={formatNumber(board.columns[column].length, locale)}
                accent={COLUMN_ACCENTS[i + 1]!}
                empty={m.pipeline.noDeals}
              >
                {board.columns[column].map((deal) => (
                  <DealCard key={deal.id} deal={deal} href={`${base}/${deal.id}`} m={m} locale={locale} />
                ))}
              </BoardColumn>
            ))}
          </Board>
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

/** One headline figure; red edge and number when it needs action. */
function Figure({ label, value, note, alert }: { label: string; value: string; note: string; alert?: boolean }) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-xl border border-zinc-200 bg-white p-3 sm:p-5",
        alert && "border-s-[3px] border-s-red-600",
      )}
    >
      <div className="truncate text-xs text-zinc-500">{label}</div>
      <div className={alert ? "mt-1 font-display text-2xl font-medium text-red-700 tabular-nums sm:mt-1.5 sm:text-3xl" : "mt-1 font-display text-2xl font-medium text-zinc-900 tabular-nums sm:mt-1.5 sm:text-3xl"}>{value}</div>
      <div className="mt-1 text-[11px] leading-snug text-zinc-500 sm:text-xs">{note}</div>
    </div>
  );
}

/** Each open deal as one row with its own progress bar, money and next step; the ones that need attention first. */
function ProgressRows({ rows, base, m, locale, now }: { rows: PipelineCard[]; base: string; m: Messages; locale: Locale; now: number }) {
  if (rows.length === 0) return <Empty>{m.pipeline.noDeals}</Empty>;
  const items = rows
    .map((d) => {
      const days = Math.floor((now - new Date(d.stageSince).getTime()) / 86_400_000);
      const overdue = d.nextTaskAt !== null && new Date(d.nextTaskAt).getTime() < now;
      return { d, days, overdue, alert: overdue || days >= STUCK_DAYS };
    })
    .sort((a, b) => Number(b.alert) - Number(a.alert) || (a.d.nextTaskAt ? new Date(a.d.nextTaskAt).getTime() : Infinity) - (b.d.nextTaskAt ? new Date(b.d.nextTaskAt).getTime() : Infinity));
  return (
    <ul className="space-y-2.5">
      {items.map(({ d, days, overdue, alert }) => {
        const steps = PROGRESS_STEPS[d.dealType];
        const at = progressIndex(d.dealType, d.stage);
        const task = d.nextTask ? (m.enums.activityType[d.nextTask as keyof typeof m.enums.activityType] ?? d.nextTask) : null;
        return (
          <li key={d.id}>
            <Link
              href={`${base}/${d.id}`}
              className={cn(
                "grid gap-x-6 gap-y-3 rounded-xl border border-zinc-200 bg-white px-5 py-4 transition-shadow hover:border-zinc-300 hover:shadow-sm lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_8rem_minmax(0,13rem)] lg:items-center",
                alert && "border-s-[3px] border-s-red-500",
              )}
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-zinc-900">{d.subject ?? d.reference}</div>
                <div className="truncate text-xs text-zinc-500">
                  <span dir="ltr">{d.reference}</span> · {m.enums.dealType[d.dealType]}
                  {d.buyers ? <> · <bdi>{d.buyers}</bdi></> : null}
                </div>
              </div>

              <div className="flex gap-1" aria-label={m.enums.dealStage[d.stage]}>
                {steps.map((step, i) => (
                  <div key={step.key} className="min-w-0 flex-1">
                    <div
                      className={cn(
                        "h-1.5 rounded-full",
                        i < at ? "bg-brand-700" : i === at ? (alert ? "bg-red-500" : "bg-amber-500") : "bg-zinc-200",
                      )}
                    />
                    <div className={cn("mt-1.5 truncate text-[11px]", i === at ? "font-semibold text-zinc-900" : "text-zinc-400")}>
                      {m.pipeline.steps[step.key]}
                    </div>
                  </div>
                ))}
              </div>

              <div className="lg:text-end">
                <div className="text-sm font-semibold text-zinc-900 tabular-nums">
                  {d.agreedPrice ? formatAedCompact(d.agreedPrice, locale) : <span className="font-normal text-zinc-400">{m.pipeline.noPrice}</span>}
                </div>
                {d.commission ? (
                  <div className="text-xs text-zinc-500">{fmt(m.pipeline.commissionShort, { amount: formatAedCompact(d.commission, locale) })}</div>
                ) : null}
              </div>

              <div className="min-w-0">
                {task ? (
                  <>
                    <bdi className="block truncate text-sm font-medium text-zinc-900">{task}</bdi>
                    <div className={cn("truncate text-xs", overdue ? "font-medium text-red-600" : "text-zinc-500")}>
                      {overdue ? `${m.pipeline.overdue} · ` : ""}
                      {formatDay(new Date(d.nextTaskAt!).toISOString().slice(0, 10), locale)}
                      {d.nextTaskBy ? ` · ${d.nextTaskBy}` : ""}
                    </div>
                  </>
                ) : (
                  <div className="text-sm text-zinc-400">{m.pipeline.noNextStep}</div>
                )}
                <div className={cn("text-[11px]", days >= STUCK_DAYS ? "font-medium text-red-600" : "text-zinc-400")}>
                  {fmt(m.pipeline.daysAtStage, { n: formatNumber(days, locale) })}
                </div>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
