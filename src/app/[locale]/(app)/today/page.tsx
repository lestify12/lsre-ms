import Link from "next/link";
import { completeActivityAction } from "@/actions/records";
import { moveToTodayAction, quickLogAction } from "@/actions/today";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, DateField, SelectField, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, cn, Empty, PageHeader } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { addDays, formatAed, formatDateTime, formatNumber, todayInDubai } from "@/lib/format";
import { agentToday, dialDigits } from "@/lib/services/today";

/**
 * The agent's day as a calendar: today's tasks and viewings placed on an hour-by-hour timeline with a line at the
 * current time, and beside it anything overdue from earlier days, the new leads waiting and the leads gone quiet.
 */
export default async function TodayPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "manageLeads")) {
    return <PageHeader title={m.today.title} subtitle={m.today.notForRole} />;
  }
  const { tasks, newLeads, followUps, asOf: now } = await agentToday(user);
  const today = todayInDubai(new Date(now));
  const nowMin = dubaiMinutes(new Date(now));
  const earlier = tasks.filter((t) => t.dueAt && todayInDubai(new Date(t.dueAt)) < today);
  const todays = tasks.filter((t) => !earlier.includes(t));
  const greeting = nowMin < 12 * 60 ? m.today.morning : nowMin < 17 * 60 ? m.today.afternoon : m.today.evening;
  const name = user.fullName.split(" - ").pop()!.trim().split(/\s+/)[0];
  const nextId = todays.find((t) => new Date(t.dueAt!).getTime() >= now)?.id;
  return (
    <>
      <div className="mb-5">
        <div className="text-sm text-zinc-500">{formatDay(new Date(now), locale)}</div>
        <h1 className="mt-0.5 font-display text-2xl font-medium text-zinc-900">{fmt(greeting, { name })}</h1>
        <p className="mt-0.5 text-sm text-zinc-500">
          {fmt(m.today.summary, { tasks: tasks.length, leads: newLeads.length, followUps: followUps.length })}
        </p>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">{m.today.schedule}</h2>
            <span className="text-xs text-zinc-500 tabular-nums">{dubaiTime(new Date(now))}</span>
          </div>
          {todays.length === 0 ? <p className="mb-3 text-sm text-zinc-500">{m.today.noTasks}</p> : null}
          {/* Phones: a plain list. Wider screens: the timeline. */}
          <ul className="space-y-2 lg:hidden">
            {todays.map((t) => (
              <li key={t.id}>
                <TaskBlock t={t} state={state(t, now, nextId)} locale={locale} m={m} wrap />
              </li>
            ))}
          </ul>
          <Timeline tasks={todays} now={now} nowMin={nowMin} nextId={nextId} locale={locale} m={m} />
        </section>

        <div className="space-y-5">
          {earlier.length ? (
            <section className="rounded-xl border border-zinc-200 border-s-4 border-s-red-500 bg-white p-4">
              <h2 className="text-sm font-semibold text-red-700">
                {m.today.overdueEarlier} · {earlier.length}
              </h2>
              <ul className="mt-2 divide-y divide-zinc-100">
                {earlier.map((t) => (
                  <li key={t.id} className="py-2.5">
                    <div className="text-sm font-medium text-zinc-900">
                      <TaskTitle t={t} locale={locale} m={m} />
                    </div>
                    <div className="text-xs text-zinc-500">
                      {[t.contactName, m.enums.activityType[t.type], formatDateTime(t.dueAt, locale)].filter(Boolean).join(" · ")}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <ContactButtons phone={t.primaryPhone} whatsapp={t.whatsappPhone} m={m} />
                      <ActionForm action={completeActivityAction} inline submitVariant="secondary" submitLabel={m.today.done}>
                        <input type="hidden" name="activityId" value={t.id} />
                      </ActionForm>
                      <ActionForm action={moveToTodayAction} inline submitVariant="secondary" submitLabel={m.today.moveToday}>
                        <input type="hidden" name="activityId" value={t.id} />
                      </ActionForm>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <LeadList
            title={m.today.newLeads}
            badge={<Badge tone="red">{formatNumber(newLeads.length, locale)}</Badge>}
            empty={m.today.noNewLeads}
            leads={newLeads}
            m={m}
            locale={locale}
            now={now}
          />
          <LeadList
            title={m.today.goneQuiet}
            badge={<Badge tone="amber">{formatNumber(followUps.length, locale)}</Badge>}
            empty={m.today.noFollowUps}
            leads={followUps}
            m={m}
            locale={locale}
            now={now}
          />
        </div>
      </div>
    </>
  );
}

type TodayTask = Awaited<ReturnType<typeof agentToday>>["tasks"][number];
type TaskState = "late" | "next" | "plain";

function state(t: TodayTask, now: number, nextId: string | undefined): TaskState {
  return t.id === nextId ? "next" : new Date(t.dueAt!).getTime() < now ? "late" : "plain";
}

const HOUR_PX = 64;
const BLOCK_MIN = 50;

/** Today's tasks on an hour grid. Tasks that overlap share the width side by side. */
function Timeline({ tasks, now, nowMin, nextId, locale, m }: { tasks: TodayTask[]; now: number; nowMin: number; nextId?: string; locale: Locale; m: Messages }) {
  const starts = tasks.map((t) => dubaiMinutes(new Date(t.dueAt!)));
  const first = Math.min(9, Math.floor(nowMin / 60), ...starts.map((x) => Math.floor(x / 60)));
  const last = Math.max(19, Math.min(Math.floor(nowMin / 60) + 1, 24), ...starts.map((x) => Math.floor(x / 60) + 1));
  // Lanes: each task takes the first lane free at its start; a run of overlapping tasks shares its lane count.
  const placed: { t: TodayTask; start: number; lane: number; lanes: number }[] = [];
  let run: typeof placed = [];
  let runEnd = -1;
  const laneEnds: number[] = [];
  const closeRun = () => {
    const n = Math.max(1, ...run.map((p) => p.lane + 1));
    for (const p of run) p.lanes = n;
    run = [];
    laneEnds.length = 0;
  };
  tasks.forEach((t, i) => {
    const start = starts[i]!;
    if (start >= runEnd) closeRun();
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = start + BLOCK_MIN;
    runEnd = Math.max(runEnd, start + BLOCK_MIN);
    const p = { t, start, lane, lanes: 1 };
    placed.push(p);
    run.push(p);
  });
  closeRun();
  const top = (min: number) => ((min - first * 60) / 60) * HOUR_PX;
  return (
    <div className="relative hidden lg:block" style={{ height: (last - first) * HOUR_PX }}>
      {Array.from({ length: last - first }, (_, i) => first + i).map((h) => (
        <div key={h} className="absolute inset-x-0 border-t border-zinc-100" style={{ top: top(h * 60) }}>
          <span className="block w-12 pt-1 text-xs text-zinc-400 tabular-nums">{String(h).padStart(2, "0")}:00</span>
        </div>
      ))}
      <div className="absolute inset-y-0 start-14 end-0">
        {placed.map(({ t, start, lane, lanes }) => (
          <div
            key={t.id}
            className="absolute px-0.5"
            style={{ top: top(start) + 2, height: (BLOCK_MIN / 60) * HOUR_PX - 4, insetInlineStart: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%` }}
          >
            <TaskBlock t={t} state={state(t, now, nextId)} locale={locale} m={m} compact={lanes > 1} />
          </div>
        ))}
      </div>
      {nowMin >= first * 60 && nowMin <= last * 60 ? (
        <div className="pointer-events-none absolute start-12 end-0 z-10 flex items-center" style={{ top: top(nowMin) - 4 }}>
          <span className="size-2 rounded-full bg-red-600" />
          <span className="h-0.5 flex-1 bg-red-600" />
        </div>
      ) : null}
    </div>
  );
}

const TYPE_EDGE: Record<string, string> = {
  viewing: "border-s-emerald-500",
  meeting: "border-s-violet-500",
  call: "border-s-blue-500",
  whatsapp: "border-s-emerald-500",
};

function TaskTitle({ t, locale, m }: { t: TodayTask; locale: Locale; m: Messages }) {
  const href = t.leadId ? `/${locale}/leads/${t.leadId}` : t.dealId ? `/${locale}/deals/${t.dealId}` : t.contactId ? `/${locale}/contacts/${t.contactId}` : null;
  const title = t.subject ?? t.contactName ?? m.enums.activityType[t.type];
  return href ? (
    <Link href={href} className="hover:underline">
      {title}
    </Link>
  ) : (
    <>{title}</>
  );
}

function TaskBlock({ t, state, locale, m, compact = false, wrap = false }: { t: TodayTask; state: TaskState; locale: Locale; m: Messages; compact?: boolean; wrap?: boolean }) {
  const dark = state === "next";
  return (
    <div
      className={cn(
        "flex items-center gap-x-3 gap-y-2 rounded-lg border-s-[3px] px-3",
        wrap ? "flex-wrap py-2.5" : "h-full overflow-hidden py-1.5",
        TYPE_EDGE[t.type] ?? "border-s-zinc-400",
        dark ? "bg-brand-700 text-white" : state === "late" ? "bg-red-50 text-zinc-900" : "bg-zinc-100 text-zinc-900",
      )}
    >
      <div className={cn("min-w-0 flex-1", wrap && "basis-48")}>
        <div className={cn("text-sm font-medium", !wrap && "truncate")}>
          <span className="tabular-nums">{dubaiTime(new Date(t.dueAt!))}</span> · <TaskTitle t={t} locale={locale} m={m} />
        </div>
        <div className={cn("truncate text-xs", dark ? "text-white/70" : "text-zinc-500")}>
          {[dark ? m.today.upNext : null, m.enums.activityType[t.type], t.contactName, state === "late" ? m.today.overdue : null].filter(Boolean).join(" · ")}
        </div>
      </div>
      {compact ? null : (
        <div className="flex shrink-0 items-center gap-1.5">
          <ContactButtons phone={t.primaryPhone} whatsapp={t.whatsappPhone} m={m} dark={dark} />
          <ActionForm action={completeActivityAction} inline submitVariant="secondary" submitLabel={m.today.done}>
            <input type="hidden" name="activityId" value={t.id} />
          </ActionForm>
        </div>
      )}
    </div>
  );
}

const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "14:30" in Dubai time. */
function dubaiTime(d: Date) {
  return hourFmt.format(d);
}

/** Minutes since midnight, Dubai time. */
function dubaiMinutes(d: Date) {
  const [h, min] = hourFmt.format(d).split(":").map(Number);
  return h! * 60 + min!;
}

function formatDay(d: Date, locale: Locale) {
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" }).format(d);
}

type TodayLead = Awaited<ReturnType<typeof agentToday>>["newLeads"][number];

function LeadList({
  title,
  badge,
  empty,
  leads,
  m,
  locale,
  now,
}: {
  title: string;
  badge: React.ReactNode;
  empty: string;
  leads: TodayLead[];
  m: Messages;
  locale: Locale;
  now: number;
}) {
  const tomorrow = addDays(todayInDubai(), 1);
  return (
    <Card title={title} actions={leads.length ? badge : null}>
      {leads.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {leads.map((l) => {
            const since = l.lastActivityAt ?? l.assignedAt;
            const hours = since ? Math.floor((now - new Date(since).getTime()) / 3_600_000) : null;
            return (
              <li key={l.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <div className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-600">{initials(l.fullName)}</div>
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <Link href={`/${locale}/leads/${l.id}`} className="truncate font-medium text-zinc-900 hover:underline">
                        {l.fullName}
                      </Link>
                      {hours !== null ? (
                        <span className={hours >= 48 ? "shrink-0 text-xs font-medium text-amber-700" : "shrink-0 text-xs text-zinc-500"}>
                          {l.lastActivityAt ? agoLabel(hours, m) : fmt(m.today.ago, { time: agoLabel(hours, m) })}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {m.enums.leadType[l.leadType]} · {m.enums.leadSource[l.source]}
                      {l.budgetMax ? ` · ${formatAed(l.budgetMax, locale)}` : ""}
                    </div>
                    {l.enquiry ? <p className="mt-1 line-clamp-2 text-sm text-zinc-700">{l.enquiry}</p> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ContactButtons phone={l.primaryPhone} whatsapp={l.whatsappPhone} m={m} />
                    <FormDrawer label={m.today.quickLog} title={`${m.today.quickLog} · ${l.fullName}`} size="md">
                      <ActionForm action={quickLogAction} submitLabel={m.today.save}>
                        <input type="hidden" name="leadId" value={l.id} />
                        <SelectField
                          name="type"
                          label={m.common.type}
                          defaultValue="call"
                          options={(["call", "whatsapp", "meeting", "note"] as const).map((t) => ({ value: t, label: m.enums.activityType[t] }))}
                        />
                        <TextAreaField name="body" label={m.today.whatHappened} rows={4} />
                        <DateField name="followUpOn" label={m.today.followUpOn} defaultValue={tomorrow} />
                        <TextField name="followUpSubject" label={m.today.followUpSubject} defaultValue={m.today.followUpDefault} />
                      </ActionForm>
                    </FormDrawer>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function agoLabel(hours: number, m: Messages) {
  return hours < 24 ? fmt(m.today.hours, { n: Math.max(hours, 0) }) : fmt(m.today.days, { n: Math.floor(hours / 24) });
}

function ContactButtons({ phone, whatsapp, m, dark = false }: { phone: string | null; whatsapp: string | null; m: Messages; dark?: boolean }) {
  const tel = dialDigits(phone);
  const wa = dialDigits(whatsapp ?? phone);
  if (!tel && !wa) return null;
  const base = "inline-flex h-9 items-center rounded-md px-3 text-xs font-medium lg:h-8";
  return (
    <>
      {tel ? (
        <a href={`tel:+${tel}`} className={`${base} ${dark ? "bg-white text-brand-700 hover:bg-zinc-100" : "bg-brand-700 text-white hover:bg-brand-800"}`}>
          {m.today.call}
        </a>
      ) : null}
      {wa ? (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={`${base} bg-emerald-600 text-white hover:bg-emerald-700`}>
          WhatsApp
        </a>
      ) : null}
    </>
  );
}
