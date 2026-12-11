import Link from "next/link";
import { completeActivityAction } from "@/actions/records";
import { quickLogAction } from "@/actions/today";
import { ActionForm, DateField, SelectField, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { addDays, formatAed, formatDateTime, todayInDubai } from "@/lib/format";
import { agentToday, dialDigits } from "@/lib/services/today";

/** The agent's start page on the phone: who to call today, with one-tap call, WhatsApp and logging. */
export default async function TodayPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "manageLeads")) {
    return <PageHeader title={m.today.title} subtitle={m.today.notForRole} />;
  }
  const { tasks, newLeads, followUps, asOf: now } = await agentToday(user);
  return (
    <>
      <PageHeader title={m.today.title} subtitle={m.today.subtitle} />
      <div className="mx-auto max-w-2xl space-y-6">
        <Card title={`${m.today.tasks} (${tasks.length})`}>
          {tasks.length === 0 ? (
            <Empty>{m.today.noTasks}</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {tasks.map((t) => {
                const overdue = t.dueAt && new Date(t.dueAt).getTime() < now;
                const href = t.leadId ? `/${locale}/leads/${t.leadId}` : t.dealId ? `/${locale}/deals/${t.dealId}` : t.contactId ? `/${locale}/contacts/${t.contactId}` : null;
                return (
                  <li key={t.id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge tone={overdue ? "red" : "amber"}>{m.enums.activityType[t.type]}</Badge>
                      {href ? (
                        <Link href={href} className="font-medium text-slate-900 hover:underline">
                          {t.subject ?? t.contactName ?? m.enums.activityType[t.type]}
                        </Link>
                      ) : (
                        <span className="font-medium">{t.subject}</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t.contactName ? `${t.contactName} · ` : ""}
                      {t.dueAt ? formatDateTime(t.dueAt, locale) : ""}
                      {overdue ? ` · ${m.today.overdue}` : ""}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <ContactButtons phone={t.primaryPhone} whatsapp={t.whatsappPhone} m={m} />
                      <ActionForm action={completeActivityAction} inline submitVariant="secondary" submitLabel={m.today.done}>
                        <input type="hidden" name="activityId" value={t.id} />
                      </ActionForm>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <LeadList title={`${m.today.newLeads} (${newLeads.length})`} empty={m.today.noNewLeads} leads={newLeads} m={m} locale={locale} now={now} />
        <LeadList title={`${m.today.followUps} (${followUps.length})`} empty={m.today.noFollowUps} leads={followUps} m={m} locale={locale} now={now} />
      </div>
    </>
  );
}

type TodayLead = Awaited<ReturnType<typeof agentToday>>["newLeads"][number];

function LeadList({ title, empty, leads, m, locale, now }: { title: string; empty: string; leads: TodayLead[]; m: Messages; locale: Locale; now: number }) {
  const tomorrow = addDays(todayInDubai(), 1);
  return (
    <Card title={title}>
      {leads.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {leads.map((l) => {
            const since = l.lastActivityAt ?? l.assignedAt;
            const hours = since ? Math.floor((now - new Date(since).getTime()) / 3_600_000) : null;
            return (
              <li key={l.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/${locale}/leads/${l.id}`} className="text-base font-medium text-slate-900 hover:underline">
                    {l.fullName}
                  </Link>
                  {hours !== null ? (
                    <span className={hours >= 48 ? "text-xs font-medium text-amber-700" : "text-xs text-slate-500"}>
                      {fmt(l.lastActivityAt ? m.today.lastContact : m.today.assignedAgo, { time: agoLabel(hours, m) })}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-slate-500">
                  {m.enums.leadType[l.leadType]} · {m.enums.leadSource[l.source]}
                  {l.budgetMax ? ` · ${formatAed(l.budgetMax, locale)}` : ""}
                </div>
                {l.enquiry ? <p className="line-clamp-2 text-sm text-slate-700">{l.enquiry}</p> : null}
                <ContactButtons phone={l.primaryPhone} whatsapp={l.whatsappPhone} m={m} />
                <details className="rounded-md border border-slate-200 p-3">
                  <summary className="cursor-pointer text-sm font-medium text-teal-700">{m.today.quickLog}</summary>
                  <ActionForm action={quickLogAction} submitLabel={m.today.save} resetOnSuccess className="mt-3 space-y-3">
                    <input type="hidden" name="leadId" value={l.id} />
                    <SelectField
                      name="type"
                      label={m.common.type}
                      defaultValue="call"
                      options={(["call", "whatsapp", "meeting", "note"] as const).map((t) => ({ value: t, label: m.enums.activityType[t] }))}
                    />
                    <TextAreaField name="body" label={m.today.whatHappened} rows={2} />
                    <div className="grid grid-cols-2 gap-3">
                      <DateField name="followUpOn" label={m.today.followUpOn} defaultValue={tomorrow} />
                      <TextField name="followUpSubject" label={m.today.followUpSubject} defaultValue={m.today.followUpDefault} />
                    </div>
                  </ActionForm>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function agoLabel(hours: number, m: Messages) {
  return hours < 24 ? fmt(m.today.hours, { n: Math.max(hours, 0) }) : fmt(m.today.days, { n: Math.floor(hours / 24) });
}

function ContactButtons({ phone, whatsapp, m }: { phone: string | null; whatsapp: string | null; m: Messages }) {
  const tel = dialDigits(phone);
  const wa = dialDigits(whatsapp ?? phone);
  if (!tel && !wa) return null;
  return (
    <div className="flex gap-2">
      {tel ? (
        <a href={`tel:+${tel}`} className="inline-flex min-h-11 items-center rounded-md bg-teal-700 px-4 text-sm font-medium text-white hover:bg-teal-800">
          {m.today.call}
        </a>
      ) : null}
      {wa ? (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-md bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700">
          WhatsApp
        </a>
      ) : null}
    </div>
  );
}
