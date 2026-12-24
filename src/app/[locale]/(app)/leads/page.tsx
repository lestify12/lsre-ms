import Link from "next/link";
import { completeActivityAction } from "@/actions/records";
import { takeLeadAction } from "@/actions/leads";
import { RenameClient } from "./rename-client";
import { quickLogAction } from "@/actions/today";
import { CallSuggestions } from "@/components/calls-table";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, DateField, SelectField, TextAreaField, TextField } from "@/components/form";
import { Board, BoardColumn, COLUMN_ACCENTS, MetaRow, SearchInput, Segmented } from "@/components/board";
import { Icon } from "@/components/icons";
import { Pager } from "@/components/pager";
import { Avatar, Badge, Empty, LinkButton, NoAccess, PageHeader } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can, recordScope } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import type { LeadStatus } from "@/lib/db-types";
import { countryFlag, countryName, phoneCountry } from "@/lib/countries";
import { addDays, daysBetween, formatAedCompact, formatDateTime, formatDay, formatNumber, todayInDubai } from "@/lib/format";
import { listActivities } from "@/lib/services/activities";
import { callAiServices } from "@/lib/services/call-ai";
import { listCalls } from "@/lib/services/calls";
import { listCommunities } from "@/lib/services/locations";
import { dialDigits } from "@/lib/services/today";
import { searchParam } from "@/lib/search-params";
import { LEAD_BOARD_COLUMNS, leadOverview, leadStageCounts, listLeadBoard, type LeadBoardCard } from "@/lib/services/lead-board";
import { canAccessLead, getLead, listLeads, type LeadView } from "@/lib/services/leads";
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
  const layout = searchParam(sp, "layout") === "board" ? "board" : "list";
  const q = searchParam(sp, "q");
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const picked = searchParam(sp, "lead");
  const base = `/${locale}/leads`;
  const href = (params: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ view, layout: layout === "board" ? "board" : undefined, status, q, ...params }).filter(([, v]) => v) as [string, string][])}`;
  const viewLabel: Record<LeadView, string> = { mine: m.leads.mine, pool: m.leads.pool, all: m.leads.allLeads };
  const now = new Date();

  const [overview, counts, board, list] = await Promise.all([
    leadOverview(user),
    leadStageCounts(user, { view, q }),
    layout === "board" ? listLeadBoard(user, { view, q }) : null,
    layout === "list" ? listLeads(user, { view, status, q, page, openOnly: true }) : null,
  ]);
  const columns = view === "pool" ? (["in_pool"] as const) : view === "mine" ? LEAD_BOARD_COLUMNS.filter((c) => c !== "in_pool") : LEAD_BOARD_COLUMNS;
  const open = columns.reduce((n, c) => n + counts[c], 0);
  const selected = list ? (list.rows.find((r) => r.id === picked) ?? (picked ? { id: picked } : list.rows[0])) : null;

  return (
    <>
      <PageHeader
        title={m.leads.title}
        subtitle={fmt(m.leadBoard.summary, { open: formatNumber(open, locale), waiting: formatNumber(counts.new, locale) })}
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

      <section className="mb-4 rounded-xl border border-zinc-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">{m.leadBoard.pipeline}</h2>
          <p className="text-xs text-zinc-500">
            {m.leadBoard.conversionRate} {overview.conversionRate === null ? "—" : `${formatNumber(overview.conversionRate, locale)}%`} · {m.leadBoard.medianResponse}{" "}
            {responseTime(overview.medianResponseHours, m, locale)} · {fmt(m.leadBoard.newThisMonthShort, { n: formatNumber(overview.newThisMonth, locale) })}
          </p>
        </div>
        <PipelineStrip
          stages={columns.map((c) => ({
            key: c,
            label: m.enums.leadStatus[c],
            n: counts[c],
            href: status === c ? href({ status: undefined, layout: undefined, lead: undefined }) : `${base}?${new URLSearchParams(Object.entries({ view, status: c, q }).filter(([, v]) => v) as [string, string][])}`,
            active: status === c,
          }))}
          locale={locale}
        />
      </section>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented items={views.map((v) => ({ href: href({ view: v, page: undefined, lead: undefined }), label: viewLabel[v], active: v === view }))} />
          <Segmented
            items={[
              { href: href({ layout: undefined, page: undefined }), label: m.pipeline.list, icon: "list", active: layout === "list" },
              { href: href({ layout: "board", status: undefined, page: undefined, lead: undefined }), label: m.pipeline.board, icon: "board", active: layout === "board" },
            ]}
          />
          {status && layout === "list" ? (
            <Link href={href({ status: undefined, page: undefined, lead: undefined })} className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100">
              {m.enums.leadStatus[status]} ✕
            </Link>
          ) : null}
        </div>
        <form action={base} className="flex flex-wrap gap-2">
          <input type="hidden" name="view" value={view} />
          {layout === "board" ? <input type="hidden" name="layout" value="board" /> : null}
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <SearchInput defaultValue={q} placeholder={m.common.searchContacts} label={m.common.search} />
          <button className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50">{m.common.search}</button>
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
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div className={`overflow-hidden rounded-xl border border-zinc-200 bg-white ${picked ? "hidden lg:block" : ""}`}>
            {list.rows.length === 0 ? (
              <Empty>{status ? fmt(m.leadBoard.noneAtStage, { stage: m.enums.leadStatus[status] }) : m.common.noResults}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {list.rows.map((l) => {
                  const last = l.lastActivityAt ?? l.assignedAt ?? l.createdAt;
                  const idle = daysBetween(last, now) >= IDLE_DAYS;
                  const name = locale === "ar" && l.fullNameAr ? l.fullNameAr : l.fullName;
                  const area = locale === "ar" && l.areaNameAr ? l.areaNameAr : l.areaName;
                  const isSel = selected?.id === l.id;
                  return (
                    <li key={l.id}>
                      <Link
                        href={href({ lead: l.id, page: page > 1 ? String(page) : undefined })}
                        scroll={false}
                        aria-current={isSel ? "true" : undefined}
                        className={`flex items-center gap-3 px-3 py-2.5 hover:bg-zinc-50 ${isSel ? "bg-brand-50 shadow-[inset_3px_0_0_var(--color-brand-700)] rtl:shadow-[inset_-3px_0_0_var(--color-brand-700)]" : ""}`}
                      >
                        <Avatar name={name} size="lg" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-medium text-zinc-900">{name}</span>
                            <span className={`shrink-0 text-xs ${idle ? "font-medium text-amber-700" : "text-zinc-500"}`}>{ago(last, now, m, locale)}</span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <span className="truncate text-xs text-zinc-500">
                              {[l.budgetMax ? formatAedCompact(l.budgetMax, locale) : null, area].filter(Boolean).join(" · ") || m.enums.leadType[l.leadType]}
                            </span>
                            <Badge tone={leadTone(l.status)}>{m.enums.leadStatus[l.status]}</Badge>
                          </div>
                          {l.nextTask ? (
                            <div className="mt-1 flex items-center gap-1 truncate text-xs text-brand-700">
                              <Icon name="calendar" className="size-3 shrink-0" />
                              <span className="truncate">
                                <bdi>{l.nextTask}</bdi>
                                {l.nextTaskAt ? <> · <bdi>{formatDateTime(l.nextTaskAt, locale)}</bdi></> : null}
                              </span>
                            </div>
                          ) : null}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {status ? (
              <div className="border-t border-zinc-100 px-3 py-2.5 text-center text-xs text-zinc-500">
                {fmt(m.leadBoard.showingStage, { stage: m.enums.leadStatus[status] })} ·{" "}
                <Link href={href({ status: undefined, page: undefined, lead: undefined })} className="font-medium text-brand-700 hover:underline">
                  {m.leadBoard.showAll}
                </Link>
              </div>
            ) : null}
            {list.hasMore || page > 1 ? (
              <div className="border-t border-zinc-100 px-3 pb-3">
                <Pager page={page} hasMore={list.hasMore} href={(p) => href({ page: String(p), lead: undefined })} labels={m.common} />
              </div>
            ) : null}
          </div>
          <div className={picked ? "" : "hidden lg:block"}>
            {picked ? (
              <Link href={href({ lead: undefined })} className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-brand-700 lg:hidden">
                <span aria-hidden className="inline-block rtl:-scale-x-100">←</span> {m.leadBoard.backToList}
              </Link>
            ) : null}
            {selected ? (
              <LeadPreview id={selected.id} m={m} locale={locale} user={user} base={`/${locale}`} />
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-200 p-10 text-center text-sm text-zinc-500">{m.leadBoard.pickLead}</div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** The pipeline as a row of arrows, light to navy, each a link that filters the list to that stage. */
function PipelineStrip({ stages, locale }: { stages: { key: string; label: string; n: number; href: string; active: boolean }[]; locale: Locale }) {
  const shades = ["bg-[#c3cbd6] text-brand-700", "bg-[#8a97ab] text-brand-700", "bg-[#4a5a72] text-white", "bg-[#22324a] text-white", "bg-[#16233a] text-white", "bg-brand-700 text-white"];
  const offset = 6 - stages.length;
  return (
    <div className="flex gap-1 overflow-x-auto">
      {stages.map((s, i) => (
        <Link
          key={s.key}
          href={s.href}
          scroll={false}
          aria-current={s.active ? "true" : undefined}
          className={`relative min-w-28 flex-1 py-2.5 pe-5 transition-opacity hover:opacity-90 ${shades[i + offset]} ${stageShape(i, stages.length)} ${
            s.active ? "shadow-[inset_0_-4px_0_#f5b45a]" : ""
          }`}
        >
          <div className="font-display text-2xl leading-tight font-medium tabular-nums">{formatNumber(s.n, locale)}</div>
          <div className="truncate text-xs">
            {s.label}
            {s.active ? " ✓" : ""}
          </div>
        </Link>
      ))}
    </div>
  );
}

/** Arrow shape for one stage: the first has a flat back edge, the rest a notch, so text gets extra room after the notch. */
function stageShape(i: number, count: number) {
  if (count === 1) return "rounded-lg ps-4";
  const first =
    "rounded-s-lg ps-4 [clip-path:polygon(0_0,calc(100%-12px)_0,100%_50%,calc(100%-12px)_100%,0_100%)] rtl:[clip-path:polygon(12px_0,100%_0,100%_100%,12px_100%,0_50%)]";
  const rest =
    "ps-7 [clip-path:polygon(0_0,calc(100%-12px)_0,100%_50%,calc(100%-12px)_100%,0_100%,12px_50%)] rtl:[clip-path:polygon(12px_0,100%_0,calc(100%-12px)_50%,100%_100%,12px_100%,0_50%)]";
  return i === 0 ? first : rest;
}

/** "3h ago" / "2d ago", for the list. */
function ago(at: Date, now: Date, m: Messages, locale: Locale) {
  const hours = Math.max(0, (now.getTime() - at.getTime()) / 3_600_000);
  if (hours < 1) return m.leadBoard.justNow;
  if (hours < 24) return fmt(m.leadBoard.hoursAgo, { n: formatNumber(Math.floor(hours), locale) });
  return fmt(m.leadBoard.daysAgo, { n: formatNumber(Math.floor(hours / 24), locale) });
}

/** The selected lead, open beside the list: contact buttons, what they want, the next task, the last call and recent activity. */
async function LeadPreview({ id, m, locale, user, base }: { id: string; m: Messages; locale: Locale; user: Awaited<ReturnType<typeof requirePermission>> & {}; base: string }) {
  const lead = await getLead(user, id);
  if (!lead) return <div className="rounded-xl border border-dashed border-zinc-200 p-10 text-center text-sm text-zinc-500">{m.common.noResults}</div>;
  const [canEdit, communities, activities, calls] = await Promise.all([
    canAccessLead(user, id, "write"),
    listCommunities(),
    listActivities({ leadId: id }, 30),
    listCalls(user, { leadId: id, limit: 1 }),
  ]);
  const inPool = lead.status === "in_pool";
  const name = locale === "ar" && lead.fullNameAr ? lead.fullNameAr : lead.fullName;
  const country = phoneCountry(lead.primaryPhone);
  const tel = dialDigits(lead.primaryPhone);
  const wa = dialDigits(lead.whatsappPhone ?? lead.primaryPhone);
  const next = activities.filter((a) => !a.completedAt && a.dueAt).sort((a, b) => a.dueAt!.getTime() - b.dueAt!.getTime())[0];
  const recent = activities.filter((a) => a.completedAt || !a.dueAt).slice(0, 4);
  const call = calls[0];
  const ai = callAiServices();
  const range = (min: string | number | null, max: string | number | null, show: (v: string | number) => string) =>
    min === null && max === null ? "—" : min !== null && max !== null && String(min) !== String(max) ? `${show(min)} – ${show(max)}` : show((min ?? max)!);
  const areas = communities.filter((c) => lead.communityIds?.includes(c.id)).map((c) => (locale === "ar" && c.nameAr ? c.nameAr : c.name));
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-medium text-brand-700 hover:bg-zinc-100";

  return (
    <article className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <header className="bg-brand-700 px-5 py-4 text-[#f4eff1]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-semibold">
              {name
                .split(/\s+/)
                .map((w) => w[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-xl font-medium">{name}</h2>
              <p className="mt-0.5 truncate text-xs text-brand-300">
                {m.enums.leadType[lead.leadType]} · {m.enums.leadSource[lead.source]}
                {country ? ` · ${countryFlag(country)} ${countryName(country, locale)}` : ""}
                {lead.ownerName ? ` · ${lead.ownerName}` : ""}
              </p>
            </div>
          </div>
          <Badge tone={leadTone(lead.status)}>{m.enums.leadStatus[lead.status]}</Badge>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          {inPool ? (
            <ActionForm action={takeLeadAction} submitLabel={m.leads.takeFromPool} submitVariant="secondary" inline>
              <input type="hidden" name="leadId" value={lead.id} />
            </ActionForm>
          ) : (
            <>
              {tel ? (
                <a href={`tel:+${tel}`} className={btn}>
                  <Icon name="phone" className="size-3.5" /> {m.today.call}
                </a>
              ) : null}
              {wa ? (
                <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={`${btn} text-emerald-700`}>
                  <Icon name="whatsapp" className="size-3.5" /> WhatsApp
                </a>
              ) : null}
              {canEdit ? (
                <FormDrawer label={m.today.quickLog} title={`${m.today.quickLog} · ${name}`} size="md" variant="bare" className={btn} icon={<Icon name="plus" className="size-3.5" />}>
                  <ActionForm action={quickLogAction} submitLabel={m.today.save}>
                    <input type="hidden" name="leadId" value={lead.id} />
                    <SelectField
                      name="type"
                      label={m.common.type}
                      defaultValue="call"
                      options={(["call", "whatsapp", "meeting", "note"] as const).map((t) => ({ value: t, label: m.enums.activityType[t] }))}
                    />
                    <TextAreaField name="body" label={m.today.whatHappened} rows={4} />
                    <DateField name="followUpOn" label={m.today.followUpOn} defaultValue={addDays(todayInDubai(), 1)} />
                    <TextField name="followUpSubject" label={m.today.followUpSubject} defaultValue={m.today.followUpDefault} />
                  </ActionForm>
                </FormDrawer>
              ) : null}
            </>
          )}
          {canEdit ? (
            <RenameClient
              leadId={lead.id}
              fullName={lead.fullName}
              fullNameAr={lead.fullNameAr}
              m={m}
              buttonClassName={btn}
            />
          ) : null}
          <Link href={`${base}/leads/${lead.id}`} className="ms-auto text-xs text-brand-300 hover:text-white">
            {m.leadBoard.openProfile} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span>
          </Link>
        </div>
      </header>

      <dl className="grid grid-cols-2 border-b border-zinc-100 sm:grid-cols-4">
        {[
          [m.leads.budget, range(lead.budgetMin, lead.budgetMax, (v) => formatAedCompact(v, locale))],
          [m.leads.bedrooms, range(lead.bedroomsMin, lead.bedroomsMax, (v) => (Number(v) === 0 ? m.listings.studio : formatNumber(v, locale)))],
          [m.leads.communities, areas.length ? areas.join(", ") : "—"],
          [m.leads.finance, lead.finance ? m.enums.finance[lead.finance] : "—"],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 border-zinc-100 px-5 py-3 not-last:border-e">
            <dt className="text-xs text-zinc-500">{label}</dt>
            <dd className="mt-0.5 truncate text-sm font-medium text-zinc-900">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="space-y-5 px-5 py-4">
        <section>
          <h3 className="mb-2 text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">{m.leadBoard.next}</h3>
          {next ? (
            <div className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${next.dueAt! < new Date() ? "border-red-200 bg-red-50/60" : "border-amber-200 bg-amber-50/60"}`}>
              <Icon name="calendar" className={`size-4 shrink-0 ${next.dueAt! < new Date() ? "text-red-700" : "text-amber-700"}`} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-zinc-900"><bdi>{next.subject ?? m.enums.activityType[next.type]}</bdi></div>
                <div className="text-xs text-zinc-500">
                  {formatDateTime(next.dueAt!, locale)}
                  {next.dueAt! < new Date() ? ` · ${m.today.overdue}` : ""}
                </div>
              </div>
              {canEdit ? (
                <ActionForm action={completeActivityAction} submitLabel={m.deals.markDone} submitVariant="secondary" inline>
                  <input type="hidden" name="activityId" value={next.id} />
                </ActionForm>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-zinc-500">{m.leadBoard.noNext}</p>
          )}
        </section>

        {call ? (
          <section>
            <h3 className="mb-2 text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">
              {m.leadBoard.lastCall} · {formatDateTime(call.startedAt, locale)}
            </h3>
            {call.summary ? <p className="text-sm leading-6 whitespace-pre-line text-zinc-700">{call.summary}</p> : <p className="text-sm text-zinc-500">{m.calls.recording}</p>}
            <CallSuggestions call={call} m={m} locale={locale} summariesOn={ai.groq || ai.openai} />
          </section>
        ) : null}

        <section>
          <h3 className="mb-2 text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">{m.leadBoard.timeline}</h3>
          {recent.length || lead.createdAt ? (
            <ul className="divide-y divide-zinc-100 text-sm">
              {recent.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2">
                  <span className="w-20 shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-center text-xs text-zinc-700">{m.enums.activityType[a.type]}</span>
                  <span className="min-w-0 flex-1 truncate"><bdi>{a.subject ?? a.body ?? ""}</bdi></span>
                  <span className="shrink-0 text-xs text-zinc-500">{formatDateTime(a.completedAt ?? a.createdAt, locale)}</span>
                </li>
              ))}
              <li className="flex items-center gap-3 py-2">
                <span className="w-20 shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-center text-xs text-zinc-700">{m.leadBoard.leadIn}</span>
                <span className="min-w-0 flex-1 truncate">{fmt(m.leadBoard.cameFrom, { source: m.enums.leadSource[lead.source] })}</span>
                <span className="shrink-0 text-xs text-zinc-500">{formatDay(lead.createdAt.toISOString().slice(0, 10), locale)}</span>
              </li>
            </ul>
          ) : null}
        </section>
      </div>
    </article>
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
