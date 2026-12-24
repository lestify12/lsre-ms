import Link from "next/link";
import type { ReactNode } from "react";
import { completeActivityAction } from "@/actions/records";
import { ActionForm } from "@/components/form";
import { Icon, type IconName } from "@/components/icons";
import { Badge, PageHeader } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { STAGE_FLOW } from "@/lib/domain/deal-stages";
import { formatAed, formatAedCompact, formatDateTime, formatDay, formatTime } from "@/lib/format";
import { dashboardData } from "@/lib/services/dashboard";
import { dealTone } from "@/lib/tones";

/**
 * Two halves: "My work" (the user's own leads, tasks due and documents about to expire) and "Business" (deal
 * value, commission, commission received by month and the pipeline by stage). Roles without deals see only the
 * first half, at full width.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const d = await dashboardData(user);
  const base = `/${locale}`;
  const business = !!d.dealStats;
  const expiring = d.expiringIds.length + d.expiringListings.length;

  return (
    <>
      <PageHeader title={m.dashboard.title} subtitle={fmt(m.dashboard.greeting, { name: user.fullName })} />
      <div className={business ? "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]" : "mx-auto max-w-3xl"}>
        <section className="space-y-4">
          <SectionLabel>{m.dashboard.myWork}</SectionLabel>
          {d.leadStats ? (
            <div className="grid grid-cols-3 gap-3">
              <WorkStat label={m.dashboard.myOpenLeads} value={d.leadStats.open} href={`${base}/leads?view=mine`} />
              <WorkStat
                label={m.dashboard.kpiFollowUp}
                value={d.leadStats.idle}
                href={`${base}/leads?view=mine`}
                attention={Number(d.leadStats.idle) > 0}
                note={
                  Number(d.leadStats.idle) === 0
                    ? m.dashboard.kpiFollowUpNone
                    : Number(d.leadStats.idle) >= Number(d.leadStats.open)
                      ? fmt(m.dashboard.kpiFollowUpAll, { n: d.leadStats.open })
                      : fmt(m.dashboard.kpiFollowUpSome, { n: d.leadStats.idle, open: d.leadStats.open })
                }
              />
              <WorkStat label={m.dashboard.kpiPool} value={d.poolCount ?? 0} href={`${base}/leads?view=pool`} note={m.dashboard.kpiPoolNote} />
            </div>
          ) : null}

          <NavyCard
            title={m.dashboard.tasksDue}
            right={
              can(user, "manageLeads") ? (
                <Link href={`${base}/today`} className="hover:text-white">
                  {d.tasks.length ? `${d.tasks.length} · ` : ""}
                  {m.dashboard.openToday} <span aria-hidden className="rtl:-scale-x-100 inline-block">→</span>
                </Link>
              ) : d.tasks.length ? (
                d.tasks.length
              ) : null
            }
          >
            {d.tasks.length === 0 ? (
              <EmptyState icon="today" title={m.dashboard.emptyTasks} note={m.dashboard.emptyTasksNote} />
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {d.tasks.map((t) => {
                  const href = t.leadId ? `${base}/leads/${t.leadId}` : t.dealId ? `${base}/deals/${t.dealId}` : t.contactId ? `${base}/contacts/${t.contactId}` : null;
                  const overdue = !!t.dueAt && t.dueAt < new Date(d.asOf);
                  return (
                    <li key={t.id} className={`flex items-center gap-3 px-4 py-2.5 ${overdue ? "bg-red-50/60" : ""}`}>
                      <span className={`font-display w-12 shrink-0 text-base tabular-nums ${overdue ? "text-red-700" : "text-zinc-800"}`}>
                        {t.dueAt ? formatTime(t.dueAt, locale) : ""}
                      </span>
                      <div className="min-w-0 flex-1">
                        {href ? (
                          <Link href={href} className="font-medium text-zinc-900 hover:underline">
                            {t.subject ?? m.enums.activityType[t.type]}
                          </Link>
                        ) : (
                          <span className="font-medium">{t.subject}</span>
                        )}
                        <div className="truncate text-xs text-zinc-500">
                          {m.enums.activityType[t.type]}
                          {t.contactName ? ` · ${t.contactName}` : ""}
                          {t.dueAt && overdue ? ` · ${m.today.overdue} · ${formatDateTime(t.dueAt, locale)}` : ""}
                        </div>
                      </div>
                      <ActionForm action={completeActivityAction} submitLabel={m.deals.markDone} submitVariant="secondary" inline>
                        <input type="hidden" name="activityId" value={t.id} />
                      </ActionForm>
                    </li>
                  );
                })}
              </ul>
            )}
          </NavyCard>

          <NavyCard title={m.dashboard.expiring} right={expiring || null}>
            {expiring === 0 ? (
              <EmptyState icon="file" title={m.dashboard.emptyExpiring} note={m.dashboard.emptyExpiringNote} />
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {d.expiringIds.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0">
                      <Link href={`${base}/contacts/${doc.contactId}`} className="font-medium text-zinc-900 hover:underline">
                        {doc.fullName}
                      </Link>
                      <div className="text-xs text-zinc-500">{m.enums.idDocType[doc.docType]}</div>
                    </div>
                    <ExpiryBadge date={doc.expiryDate} today={d.today} locale={locale} m={m} />
                  </li>
                ))}
                {d.expiringListings.map((l) => {
                  const permitFirst = !!l.permitExpiry && (!l.sellerAgreementExpiry || l.permitExpiry <= l.sellerAgreementExpiry);
                  return (
                    <li key={l.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                      <div className="min-w-0">
                        <Link href={`${base}/listings/${l.id}`} className="font-medium text-zinc-900 hover:underline">
                          {[l.buildingName, l.unitNumber].filter(Boolean).join(" ") || <span dir="ltr">{l.reference}</span>}
                        </Link>
                        <div className="text-xs text-zinc-500">{permitFirst ? m.listings.permit : m.listings.formA}</div>
                      </div>
                      <ExpiryBadge date={permitFirst ? l.permitExpiry : l.sellerAgreementExpiry} today={d.today} locale={locale} m={m} />
                    </li>
                  );
                })}
              </ul>
            )}
          </NavyCard>
        </section>

        {business ? (
          <section className="space-y-4">
            <SectionLabel>{m.dashboard.business}</SectionLabel>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <NavyStat label={m.dashboard.pipelineValue} value={formatAedCompact(d.dealStats!.value ?? 0, locale)} note={fmt(m.dashboard.dealsCount, { n: d.dealStats!.open })} href={`${base}/deals`} />
              {d.commission ? (
                <>
                  <NavyStat label={m.dashboard.expectedCommission} value={formatAedCompact(d.commission.expected ?? 0, locale)} note={m.dashboard.kpiExpectedNote} />
                  <NavyStat label={m.dashboard.kpiReceived} value={formatAedCompact(d.commission.received ?? 0, locale)} note={m.dashboard.kpiReceivedNote} good />
                </>
              ) : null}
            </div>

            {d.receivedByMonth ? (
              <NavyCard
                title={m.dashboard.receivedByMonth}
                right={`${m.dashboard.last6Months} · ${shortAed(d.receivedByMonth.reduce((a, x) => a + x.amount, 0), locale)}`}
              >
                {d.receivedByMonth.some((x) => x.amount) ? (
                  <div className="p-4">
                    <MonthBars months={d.receivedByMonth} locale={locale} />
                  </div>
                ) : (
                  <EmptyState icon="payouts" title={m.dashboard.emptyCommission} note={m.dashboard.emptyCommissionNote} />
                )}
              </NavyCard>
            ) : null}

            <NavyCard
              title={m.dashboard.dealsByStage}
              right={`${d.dealStats!.open} · ${formatAedCompact(d.dealStats!.value ?? 0, locale)}`}
            >
              {d.stageCounts.length ? (
                <StageRows rows={d.stageCounts} m={m} locale={locale} />
              ) : (
                <EmptyState icon="deals" title={m.dashboard.emptyDeals} note={m.dashboard.emptyDealsNote} href={`${base}/deals`} link={m.dashboard.openDeals} />
              )}
            </NavyCard>

            {d.recentDeals.length > 0 ? (
              <NavyCard title={m.dashboard.recentDeals}>
                <ul className="divide-y divide-zinc-100 text-sm">
                  {d.recentDeals.map((deal) => (
                    <li key={deal.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                      <Link href={`${base}/deals/${deal.id}`} className="font-medium text-zinc-900 hover:underline" dir="ltr">
                        {deal.reference}
                      </Link>
                      <span className="flex items-center gap-2">
                        <span className="text-zinc-600 tabular-nums">{deal.agreedPrice ? formatAedCompact(deal.agreedPrice, locale) : ""}</span>
                        <Badge tone={dealTone(deal.stage)}>{m.enums.dealStage[deal.stage]}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              </NavyCard>
            ) : null}
          </section>
        ) : null}
      </div>
    </>
  );
}

/** A "My work" number: white, turning soft amber with a dot when it needs the user's attention. */
function WorkStat({ label, value, note, href, attention = false }: { label: string; value: ReactNode; note?: string; href?: string; attention?: boolean }) {
  const body = (
    <div
      className={`flex h-full flex-col rounded-xl border p-4 transition-colors ${
        attention ? "border-amber-200 bg-amber-50/60 hover:border-amber-300" : "border-zinc-200 bg-white hover:border-zinc-400"
      }`}
    >
      <div className="flex items-center gap-1.5 truncate text-xs text-zinc-500">
        {attention ? <span className="size-1.5 shrink-0 rounded-full bg-amber-500" /> : null}
        {label}
      </div>
      <div className="font-display mt-2 text-[1.75rem] leading-tight font-medium text-zinc-900 tabular-nums">{value}</div>
      <div className={`mt-0.5 min-h-4 truncate text-xs ${attention ? "text-amber-700" : "text-zinc-500"}`}>{note}</div>
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

/** A "Business" number: brand navy, so money stands apart from the day-to-day counts. */
function NavyStat({ label, value, note, href, good = false }: { label: string; value: ReactNode; note?: string; href?: string; good?: boolean }) {
  const body = (
    <div className="flex h-full flex-col rounded-xl bg-brand-700 p-4 text-[#f4eff1] transition-colors hover:bg-brand-600">
      <div className="truncate text-xs text-brand-300">{label}</div>
      <div className="font-display mt-2 text-[1.75rem] leading-tight font-medium tabular-nums">{value}</div>
      <div className={`mt-0.5 min-h-4 truncate text-xs ${good ? "text-emerald-300" : "text-brand-300"}`}>{note}</div>
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="text-xs font-medium tracking-[0.14em] text-zinc-500 uppercase">{children}</h2>;
}

/** A card with a navy title bar, matching the Business numbers and the sidebar. */
function NavyCard({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <header className="flex items-center justify-between gap-3 bg-brand-700 px-4 py-2.5 text-[#f4eff1]">
        <h3 className="truncate text-sm font-medium">{title}</h3>
        {right !== null && right !== undefined ? <span className="shrink-0 text-xs text-brand-300 tabular-nums">{right}</span> : null}
      </header>
      {children}
    </section>
  );
}

/** What an empty card says: an icon, a line saying so, what will show there, and where to go. */
function EmptyState({ icon, title, note, href, link }: { icon: IconName; title: string; note: string; href?: string; link?: string }) {
  return (
    <div className="px-4 py-8 text-center">
      <div className="mx-auto mb-2 grid size-9 place-items-center rounded-full bg-zinc-100 text-zinc-500">
        <Icon name={icon} className="size-4" />
      </div>
      <div className="text-sm font-medium text-zinc-900">{title}</div>
      <div className="mt-0.5 text-xs text-zinc-500">{note}</div>
      {href && link ? (
        <Link href={href} className="mt-2 inline-block text-xs font-medium text-brand-700 hover:underline">
          {link} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span>
        </Link>
      ) : null}
    </div>
  );
}

/** "AED 157K" without the currency, for a header that already says AED. */
function shortAed(amount: number, locale: Locale) {
  return amount ? formatAedCompact(amount, locale)
        .replace(/[\u200f\u200e]/gu, "")
        .replace(/\s*(AED|د\.إ\.?)\s*/u, " ")
        .trim() : "0";
}

function ExpiryBadge({ date, today, locale, m }: { date: string | null; today: string; locale: Locale; m: Messages }) {
  if (!date) return null;
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return (
    <Badge tone={days < 0 ? "red" : "amber"}>
      {formatDay(date, locale)} · {days < 0 ? m.dashboard.expired : fmt(m.dashboard.daysShort, { n: days })}
    </Badge>
  );
}

type Data = Awaited<ReturnType<typeof dashboardData>>;

/** Commission received per month: one series, so one colour, with this month in navy and its value on each bar. */
function MonthBars({ months, locale }: { months: NonNullable<Data["receivedByMonth"]>; locale: Locale }) {
  const max = Math.max(1, ...months.map((x) => x.amount));
  const label = new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { month: "short", timeZone: "UTC" });
  return (
    <div className="flex h-44 items-end gap-3 pt-2">
      {months.map((x, i) => (
        <div key={x.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${x.month}: ${formatAed(x.amount, locale)}`}>
          <span className="text-xs font-medium text-zinc-700 tabular-nums">{shortAed(x.amount, locale)}</span>
          <div
            className={`w-full max-w-10 rounded-t ${i === months.length - 1 ? "bg-brand-700" : "bg-brand-300"}`}
            style={{ height: `${Math.max((x.amount / max) * 100, x.amount ? 2 : 0)}%`, minHeight: x.amount ? 4 : 1 }}
          />
          <span className="text-xs text-zinc-500">{label.format(new Date(`${x.month}-01T00:00:00Z`))}</span>
        </div>
      ))}
    </div>
  );
}

/** Open deals by stage, in the order deals move through them (secondary first, then off-plan): bar, count and value. */
function StageRows({ rows, m, locale }: { rows: Data["stageCounts"]; m: Messages; locale: Locale }) {
  const both = new Set(rows.map((r) => r.dealType)).size > 1;
  const ordered = (["secondary", "offplan"] as const).flatMap((type) =>
    STAGE_FLOW[type].flatMap((stage) => rows.filter((r) => r.dealType === type && r.stage === stage)),
  );
  const max = Math.max(1, ...ordered.map((r) => Number(r.value ?? 0)));
  return (
    <ul className="divide-y divide-zinc-100 text-sm">
      {ordered.map((r) => (
        <li key={`${r.dealType}-${r.stage}`} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_2rem_4.5rem] items-center gap-3 px-4 py-2.5">
          <span className="truncate">
            {m.enums.dealStage[r.stage]}
            {both ? <span className="text-xs text-zinc-400"> · {m.enums.dealType[r.dealType]}</span> : null}
          </span>
          <div className="h-1.5 rounded-full bg-zinc-100">
            <div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${Math.max(2, (Number(r.value ?? 0) / max) * 100)}%` }} />
          </div>
          <span className="text-end font-medium tabular-nums">{r.n}</span>
          <span className="text-end text-xs text-zinc-500 tabular-nums">{shortAed(Number(r.value ?? 0), locale)}</span>
        </li>
      ))}
    </ul>
  );
}
