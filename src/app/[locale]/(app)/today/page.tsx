import Link from "next/link";
import { completeActivityAction } from "@/actions/records";
import { quickLogAction } from "@/actions/today";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, DateField, SelectField, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { addDays, formatAed, formatDateTime, todayInDubai } from "@/lib/format";
import { agentToday, dialDigits } from "@/lib/services/today";

/**
 * The agent's day: a greeting, today's schedule hour by hour (tasks and viewings, with anything overdue from
 * earlier days on top), and beside it the new leads waiting and the leads due a follow-up.
 */
export default async function TodayPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "manageLeads")) {
    return <PageHeader title={m.today.title} subtitle={m.today.notForRole} />;
  }
  const { tasks, newLeads, followUps, asOf: now } = await agentToday(user);
  const today = todayInDubai(new Date(now));
  const nowHour = dubaiHour(new Date(now));
  const earlier = tasks.filter((t) => t.dueAt && todayInDubai(new Date(t.dueAt)) < today);
  const todays = tasks.filter((t) => !earlier.includes(t));
  const hours = todays.map((t) => dubaiHour(new Date(t.dueAt!)));
  const first = Math.min(9, nowHour, ...hours);
  const last = Math.max(18, Math.min(nowHour, 22), ...hours);
  const greeting = nowHour < 12 ? m.today.morning : nowHour < 17 ? m.today.afternoon : m.today.evening;
  const name = user.fullName.split(" - ").pop()!.trim().split(/\s+/)[0];
  return (
    <>
      <PageHeader
        title={fmt(greeting, { name })}
        subtitle={fmt(m.today.summary, { tasks: tasks.length, leads: newLeads.length, followUps: followUps.length })}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card title={m.today.schedule} actions={<span className="text-xs text-zinc-500">{formatDay(new Date(now), locale)}</span>}>
          {earlier.length ? (
            <div className="-mt-1 mb-2 border-b border-zinc-100 pb-3">
              <div className="mb-2 text-xs font-medium tracking-wide text-red-700 uppercase">{m.today.overdueEarlier}</div>
              <div className="space-y-2">
                {earlier.map((t) => (
                  <TaskBlock key={t.id} t={t} tone="overdue" locale={locale} m={m} label={formatDateTime(t.dueAt, locale)} />
                ))}
              </div>
            </div>
          ) : null}
          <ol>
            {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((h) => {
              const due = todays.filter((t) => dubaiHour(new Date(t.dueAt!)) === h);
              return (
                <li key={h} className={`${due.length || h === nowHour ? "flex" : "hidden lg:flex"} gap-3 border-t border-zinc-100 py-2 first:border-t-0`}>
                  <div className="w-12 shrink-0 pt-0.5 text-xs text-zinc-500 tabular-nums">{String(h).padStart(2, "0")}:00</div>
                  <div className="min-w-0 flex-1 space-y-2">
                    {due.map((t) => (
                      <TaskBlock
                        key={t.id}
                        t={t}
                        tone={new Date(t.dueAt!).getTime() < now ? "overdue" : t.type === "viewing" ? "viewing" : "plain"}
                        locale={locale}
                        m={m}
                        label={dubaiTime(new Date(t.dueAt!))}
                      />
                    ))}
                  </div>
                  {h === nowHour ? <div className="shrink-0 pt-0.5 text-xs font-medium text-red-700">● {m.today.now}</div> : null}
                </li>
              );
            })}
          </ol>
          {tasks.length === 0 ? <p className="pt-2 text-sm text-zinc-500">{m.today.noTasks}</p> : null}
        </Card>

        <div className="space-y-5">
          <LeadList
            title={m.today.newLeads}
            badge={<Badge tone="green">{fmt(m.today.waiting, { n: newLeads.length })}</Badge>}
            empty={m.today.noNewLeads}
            leads={newLeads}
            m={m}
            locale={locale}
            now={now}
          />
          <LeadList
            title={m.today.followUps}
            badge={<Badge tone="amber">{fmt(m.today.leadsCount, { n: followUps.length })}</Badge>}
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

const TONES = {
  overdue: "bg-red-50 text-zinc-900",
  viewing: "bg-brand-700 text-white",
  plain: "bg-brand-50 text-zinc-900",
} as const;

function TaskBlock({ t, tone, label, locale, m }: { t: TodayTask; tone: keyof typeof TONES; label: string; locale: Locale; m: Messages }) {
  const href = t.leadId ? `/${locale}/leads/${t.leadId}` : t.dealId ? `/${locale}/deals/${t.dealId}` : t.contactId ? `/${locale}/contacts/${t.contactId}` : null;
  const title = t.subject ?? t.contactName ?? m.enums.activityType[t.type];
  return (
    <div className={`rounded-lg px-3 py-2 ${TONES[tone]}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-medium">
            <span className="tabular-nums">{label}</span> ·{" "}
            {href ? (
              <Link href={href} className="hover:underline">
                {title}
              </Link>
            ) : (
              title
            )}
          </div>
          <div className={`text-xs ${tone === "viewing" ? "text-white/70" : "text-zinc-500"}`}>
            {[t.contactName, m.enums.activityType[t.type], tone === "overdue" ? m.today.overdue : null].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ContactButtons phone={t.primaryPhone} whatsapp={t.whatsappPhone} m={m} dark={tone === "viewing"} />
          <ActionForm action={completeActivityAction} inline submitVariant="secondary" submitLabel={m.today.done}>
            <input type="hidden" name="activityId" value={t.id} />
          </ActionForm>
        </div>
      </div>
    </div>
  );
}

const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "14:30" in Dubai time. */
function dubaiTime(d: Date) {
  return hourFmt.format(d);
}

function dubaiHour(d: Date) {
  return Number(hourFmt.format(d).slice(0, 2));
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
