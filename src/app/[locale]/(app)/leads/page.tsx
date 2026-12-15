import Link from "next/link";
import { Board, BoardColumn, COLUMN_ACCENTS, MetaRow, monthDelta, SearchInput, Segmented } from "@/components/board";
import { Icon } from "@/components/icons";
import { Pager } from "@/components/pager";
import { Avatar, Badge, Card, Empty, LinkButton, NoAccess, PageHeader, Stat, StatGroup, Table, Td, Th } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can, recordScope } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import type { LeadStatus } from "@/lib/db-types";
import { daysBetween, formatAed, formatAedCompact, formatDay, formatNumber } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { LEAD_BOARD_COLUMNS, leadOverview, listLeadBoard, type LeadBoardCard } from "@/lib/services/lead-board";
import { listLeads, type LeadView } from "@/lib/services/leads";
import { leadTone } from "@/lib/tones";

/** Days without contact after which a lead is flagged. */
const IDLE_DAYS = 3;

export default async function LeadsPage({ searchParams }: PageProps<"/[locale]/leads">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageLeads");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const views: LeadView[] = ["mine", "pool", "all"];
  const requested = searchParam(sp, "view") as LeadView | undefined;
  const view: LeadView = requested && views.includes(requested) ? requested : recordScope(user, "write") === "own" ? "mine" : "all";
  const rawStatus = searchParam(sp, "status");
  const status = rawStatus && rawStatus in m.enums.leadStatus ? (rawStatus as LeadStatus) : undefined;
  const layout = status || searchParam(sp, "layout") === "list" ? "list" : "board";
  const q = searchParam(sp, "q");
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const base = `/${locale}/leads`;
  const href = (params: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ view, layout: layout === "list" ? "list" : undefined, status, q, ...params }).filter(([, v]) => v) as [string, string][])}`;
  const viewLabel: Record<LeadView, string> = { mine: m.leads.mine, pool: m.leads.pool, all: m.leads.allLeads };
  const now = new Date();

  const [overview, board, list] = await Promise.all([
    leadOverview(user),
    layout === "board" ? listLeadBoard(user, { view, q }) : null,
    layout === "list" ? listLeads(user, { view, status, q, page }) : null,
  ]);
  const deltaTexts = { vsLastMonth: (pct: number) => fmt(m.pipeline.vsLastMonth, { pct: formatNumber(pct, locale) }), noLastMonth: m.pipeline.noLastMonth };
  const columns = view === "pool" ? (["in_pool"] as const) : view === "mine" ? LEAD_BOARD_COLUMNS.filter((c) => c !== "in_pool") : LEAD_BOARD_COLUMNS;

  return (
    <>
      <PageHeader
        title={m.leads.title}
        actions={
          <>
            {can(user, "importLeads") ? (
              <LinkButton href={`${base}/import`} variant="secondary">
                {m.leadImport.title}
              </LinkButton>
            ) : null}
            <LinkButton href={`${base}/new`}>
              <Icon name="plus" /> {m.leads.new}
            </LinkButton>
          </>
        }
      />

      <div className="mb-6 grid gap-3 lg:grid-cols-3">
        <StatGroup title={m.leadBoard.flow} hint={m.leadBoard.flowHint}>
          <Stat label={m.leadBoard.newThisMonth} value={formatNumber(overview.newThisMonth, locale)} delta={monthDelta(overview.newChange, deltaTexts)} />
          <Stat
            label={m.leadBoard.waiting}
            value={formatNumber(overview.waiting, locale)}
            note={m.leadBoard.waitingNote}
            tone={overview.waiting > 0 ? "amber" : undefined}
            href={`${base}?view=${view}&layout=list&status=new`}
          />
        </StatGroup>
        <StatGroup title={m.leadBoard.response} hint={m.leadBoard.responseHint}>
          <Stat
            label={m.leadBoard.medianResponse}
            value={responseTime(overview.medianResponseHours, m, locale)}
            note={overview.medianResponseHours === null ? m.leadBoard.noResponses : m.leadBoard.responseNote}
          />
          <Stat label={m.leadBoard.inPool} value={formatNumber(overview.inPool, locale)} note={m.leadBoard.inPoolNote} href={`${base}?view=pool`} />
        </StatGroup>
        <StatGroup title={m.leadBoard.conversion} hint={m.leadBoard.conversionHint}>
          <Stat label={m.leadBoard.conversionRate} value={overview.conversionRate === null ? "—" : `${formatNumber(overview.conversionRate, locale)}%`} note={m.leadBoard.last12} />
          <Stat label={m.leadBoard.converted} value={formatNumber(overview.yearConverted, locale)} note={m.leadBoard.last12} />
        </StatGroup>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented items={views.map((v) => ({ href: href({ view: v, page: undefined }), label: viewLabel[v], active: v === view }))} />
          <Segmented
            items={[
              { href: href({ layout: undefined, status: undefined, page: undefined }), label: m.pipeline.board, icon: "board", active: layout === "board" },
              { href: href({ layout: "list", page: undefined }), label: m.pipeline.list, icon: "list", active: layout === "list" },
            ]}
          />
        </div>
        <form action={base} className="flex flex-wrap gap-2">
          <input type="hidden" name="view" value={view} />
          {layout === "list" ? <input type="hidden" name="layout" value="list" /> : null}
          <SearchInput defaultValue={q} placeholder={m.common.searchContacts} label={m.common.search} />
          {layout === "list" ? (
            <select name="status" defaultValue={status ?? ""} aria-label={m.common.status} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm">
              <option value="">{m.common.all}</option>
              {Object.entries(m.enums.leadStatus).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ) : null}
          <button className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50">{m.common.filter}</button>
        </form>
      </div>

      {board ? (
        <>
          <p className="mb-3 text-xs text-zinc-500">{board.truncated ? m.leadBoard.truncated : m.leadBoard.boardNote}</p>
          <Board>
            {columns.map((column) => (
              <BoardColumn
                key={column}
                title={m.enums.leadStatus[column]}
                count={formatNumber(board.columns[column].length, locale)}
                accent={COLUMN_ACCENTS[LEAD_BOARD_COLUMNS.indexOf(column)]!}
                empty={m.leadBoard.noLeads}
              >
                {board.columns[column].map((lead) => (
                  <LeadCard key={lead.id} lead={lead} href={`${base}/${lead.id}`} m={m} locale={locale} now={now} />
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
                  <Th>{m.leads.contact}</Th>
                  <Th>{m.leads.leadType}</Th>
                  <Th>{m.leads.budget}</Th>
                  <Th>{m.leads.source}</Th>
                  <Th>{m.common.status}</Th>
                  <Th>{m.leads.assignedTo}</Th>
                  <Th>{m.leads.lastActivity}</Th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((l) => {
                  const last = l.lastActivityAt ?? l.assignedAt ?? l.createdAt;
                  const idle = daysBetween(last, now);
                  return (
                    <tr key={l.id} className="hover:bg-zinc-50">
                      <Td>
                        <Link href={`${base}/${l.id}`} className="font-medium text-zinc-900 hover:underline">
                          {locale === "ar" && l.fullNameAr ? l.fullNameAr : l.fullName}
                        </Link>
                        <div className="text-xs text-zinc-500" dir="ltr">
                          {l.primaryPhone}
                        </div>
                      </Td>
                      <Td>{m.enums.leadType[l.leadType]}</Td>
                      <Td className="tabular-nums">{l.budgetMax ? formatAed(l.budgetMax, locale) : "—"}</Td>
                      <Td>{m.enums.leadSource[l.source]}</Td>
                      <Td>
                        <Badge tone={leadTone(l.status)}>{m.enums.leadStatus[l.status]}</Badge>
                      </Td>
                      <Td>{l.ownerName ?? <span className="text-zinc-500">{l.teamName ?? m.common.unassigned}</span>}</Td>
                      <Td>
                        <span className={idle >= IDLE_DAYS && l.status !== "lost" && l.status !== "converted" ? "font-medium text-amber-700" : ""}>
                          {formatDay(last.toISOString(), locale)}
                        </span>
                      </Td>
                    </tr>
                  );
                })}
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

function responseTime(hours: number | null, m: Messages, locale: Locale) {
  if (hours === null) return "—";
  if (hours < 1) return m.leadBoard.underHour;
  if (hours < 48) return fmt(m.leadBoard.hours, { n: formatNumber(hours, locale, 1) });
  return fmt(m.leadBoard.days, { n: formatNumber(hours / 24, locale, 1) });
}

function LeadCard({ lead, href, m, locale, now }: { lead: LeadBoardCard; href: string; m: Messages; locale: Locale; now: Date }) {
  const idle = daysBetween(lead.lastTouch, now);
  const name = locale === "ar" && lead.fullNameAr ? lead.fullNameAr : lead.fullName;
  const bedrooms =
    lead.bedroomsMin !== null || lead.bedroomsMax !== null
      ? lead.bedroomsMin === lead.bedroomsMax || lead.bedroomsMax === null || lead.bedroomsMin === null
        ? fmt(m.leadBoard.bedroomsOne, { n: (lead.bedroomsMin ?? lead.bedroomsMax)! })
        : fmt(m.leadBoard.bedroomsValue, { min: lead.bedroomsMin, max: lead.bedroomsMax })
      : null;
  return (
    <Link href={href} className="group block rounded-xl border border-zinc-200 bg-white p-3 transition-shadow hover:border-zinc-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-zinc-900">{name}</div>
          <div className="text-xs text-zinc-500 tabular-nums" dir="ltr">
            {lead.primaryPhone}
          </div>
        </div>
        <Badge tone={lead.leadType === "offplan_buyer" ? "blue" : "gray"}>{m.enums.leadType[lead.leadType]}</Badge>
      </div>
      <div className="mt-2.5 text-lg font-semibold tracking-tight text-zinc-900 tabular-nums">
        {lead.budgetMax ? formatAedCompact(lead.budgetMax, locale) : <span className="text-sm font-normal text-zinc-400">{m.leadBoard.noBudget}</span>}
      </div>
      <div className="mt-2 space-y-1.5">
        <MetaRow icon="source" label={m.leads.source} value={m.enums.leadSource[lead.source]} />
        {bedrooms ? <MetaRow icon="listings" label={m.leadBoard.bedrooms} value={bedrooms} /> : null}
        <MetaRow icon="calendar" label={m.leads.lastActivity} value={formatDay(lead.lastTouch.toISOString().slice(0, 10), locale)} />
      </div>
      <div className="mt-3 flex items-center gap-2 border-t border-zinc-100 pt-2.5 text-xs text-zinc-500">
        {lead.ownerName ? <Avatar name={lead.ownerName} /> : null}
        <span className="truncate">{lead.ownerName ?? lead.teamName ?? m.common.unassigned}</span>
        {idle >= IDLE_DAYS ? (
          <span className={"ms-auto shrink-0 rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700 ring-1 ring-amber-200 ring-inset"}>
            {fmt(m.leadBoard.idle, { n: idle })}
          </span>
        ) : (
          <span className="ms-auto flex shrink-0 items-center gap-1" title={fmt(m.leadBoard.activities, { n: lead.activities })}>
            <Icon name="chat" className="size-3.5" />
            {formatNumber(lead.activities, locale)}
          </span>
        )}
      </div>
    </Link>
  );
}
