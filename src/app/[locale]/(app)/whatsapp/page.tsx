import Link from "next/link";
import { redirect } from "next/navigation";
import { deleteChatAction, deleteChatMessageAction, sendChatTextAction } from "@/actions/social";
import { ActionForm, TextAreaField } from "@/components/form";
import { Alert, Badge, cn, Empty, NoAccess } from "@/components/ui";
import { Icon } from "@/components/icons";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { countryFlag, countryName, phoneCountry } from "@/lib/countries";
import { formatAedCompact, formatDateTime, formatNumber } from "@/lib/format";
import { listActivities } from "@/lib/services/activities";
import { listCalls } from "@/lib/services/calls";
import { getLead } from "@/lib/services/leads";
import { listCommunities } from "@/lib/services/locations";
import { quickReplies } from "@/lib/services/wa-quick";
import { siteCompany } from "@/lib/services/website";
import { dialDigits } from "@/lib/services/today";
import { leadTone } from "@/lib/tones";
import type { Messages } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import type { CurrentUser } from "@/lib/auth/permissions";
import { chatForLead, getChat, listChats, waTemplates } from "@/lib/services/social-funnel";
import { ChatRefresher, QuickReplies, TemplateForm } from "./chat-client";
import { flagLabel, SmsFlagChips } from "@/components/sms-thread";
import type { GuardFlag } from "@/lib/services/ai-review";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f-]{36}$/i;

/** Agents' WhatsApp: their clients' chats on the company number, answered from the CRM. */
export default async function WhatsAppPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { locale, m } = await getI18n();
  const s = m.social;
  const user = await requirePermission("manageLeads");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const leadId = one(sp.lead);
  if (leadId && UUID.test(leadId)) {
    const id = await chatForLead(user, leadId).catch(() => null);
    if (id) redirect(`/${locale}/whatsapp?c=${id}`);
  }
  const canDelete = can(user, "manageSettings");
  const q = one(sp.q) ?? "";
  const selected = one(sp.c);
  const tabs = ["all", "unread", "mine", "waiting"] as const;
  const tab = tabs.find((x) => x === one(sp.f)) ?? "all";
  const [allChats, chat] = await Promise.all([
    listChats(user, { q }),
    selected && UUID.test(selected) ? getChat(user, selected).catch(() => null) : Promise.resolve(null),
  ]);
  const unreadChats = allChats.filter((c) => c.unread > 0).length;
  const waitingChats = allChats.filter((c) => c.awaitingDirector).length;
  const chats = allChats.filter((c) =>
    tab === "unread" ? c.unread > 0 : tab === "mine" ? c.ownerUserId === user.id : tab === "waiting" ? Boolean(c.awaitingDirector) : true,
  );
  const listHref = (extra: Record<string, string | undefined>) =>
    `/${locale}/whatsapp?${new URLSearchParams(Object.entries({ f: tab === "all" ? undefined : tab, q: q || undefined, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const writing = Boolean(chat?.configured && chat.canWrite && chat.windowOpen);
  const [quick, company] = await Promise.all([
    writing && chat?.leadId ? quickReplies(chat.leadId, user.id) : null,
    chat?.canWrite ? siteCompany() : null,
  ]);
  let templatesError: string | null = null;
  const templates =
    chat?.canWrite && chat.configured && !chat.windowOpen
      ? await waTemplates().catch((e: unknown) => {
          templatesError = e instanceof Error ? e.message : "unknown error";
          return [];
        })
      : [];
  const firstName = (n: string | null | undefined) => (n ?? "").trim().split(/\s+/)[0] ?? "";
  const clockFmt = new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-AE", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });

  return (
    <>
      <div className={cn("mb-5 flex flex-wrap items-end justify-between gap-3", chat && "hidden md:flex")}>
        <div>
          <h1 className="font-display text-2xl font-medium text-zinc-900">{s.chatTitle}</h1>
          <p className="mt-0.5 text-sm text-zinc-500">{s.chatHelp}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {unreadChats ? (
            <Link href={listHref({ f: "unread" })} className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
              {s.unreadCount.replace("{n}", formatNumber(unreadChats, locale))}
            </Link>
          ) : null}
          {waitingChats ? (
            <Link href={listHref({ f: "waiting" })} className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
              {s.waitingCount.replace("{n}", formatNumber(waitingChats, locale))}
            </Link>
          ) : null}
        </div>
      </div>
      <div className="grid h-[calc(100dvh-11rem)] min-h-[32rem] grid-cols-1 overflow-hidden rounded-xl border border-zinc-200 bg-white md:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)_18rem]">
        <aside className={cn("flex min-h-0 flex-col border-zinc-200 md:border-e", chat && "hidden md:flex")}>
          <div className="space-y-2.5 border-b border-zinc-100 p-3">
            <form>
              {tab !== "all" ? <input type="hidden" name="f" value={tab} /> : null}
              <input
                name="q"
                defaultValue={q}
                placeholder={s.searchChats}
                className="block h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none"
                aria-label={s.searchChats}
              />
            </form>
            <nav className="flex gap-0.5 rounded-lg bg-zinc-100 p-0.5 text-xs">
              {tabs.map((x) => (
                <Link
                  key={x}
                  href={listHref({ f: x === "all" ? undefined : x })}
                  aria-current={x === tab ? "page" : undefined}
                  className={cn("flex-1 rounded-md px-2 py-1.5 text-center font-medium whitespace-nowrap", x === tab ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900")}
                >
                  {{ all: s.tabAll, unread: s.tabUnread, mine: s.tabMine, waiting: s.tabWaiting }[x]}
                  {x === "unread" && unreadChats ? ` ${formatNumber(unreadChats, locale)}` : ""}
                </Link>
              ))}
            </nav>
          </div>
          {chats.length === 0 ? (
            <div className="p-4">
              <Empty>{s.noChats}</Empty>
            </div>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-zinc-100 overflow-y-auto">
              {chats.map((c) => {
                const name = c.fullName ?? c.profileName ?? c.phone;
                const active = c.id === chat?.id;
                return (
                  <li key={c.id}>
                    <Link
                      href={listHref({ c: c.id })}
                      className={cn(
                        "flex gap-3 px-3.5 py-3 hover:bg-zinc-50",
                        active && "bg-brand-50 shadow-[inset_3px_0_0_var(--color-brand-700)] rtl:shadow-[inset_-3px_0_0_var(--color-brand-700)]",
                      )}
                    >
                      <Initials name={name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-medium text-zinc-900">{name}</span>
                          {c.lastMessageAt ? (
                            <span className={cn("shrink-0 text-[11px]", c.unread > 0 ? "font-semibold text-emerald-700" : "text-zinc-400")}>{shortAgo(new Date(c.lastMessageAt), locale)}</span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span dir="auto" className="truncate text-xs text-zinc-500">{c.lastPreview ?? c.phone}</span>
                          {c.unread > 0 ? <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-emerald-600 px-1.5 text-[11px] font-semibold text-white">{c.unread}</span> : null}
                        </div>
                        {Array.isArray(c.flags) && c.flags.length > 0 ? (
                          <div className="mt-1">
                            <SmsFlagChips flags={c.flags as unknown as GuardFlag[]} m={m} />
                          </div>
                        ) : null}
                        {c.awaitingDirector ? (
                          <div className="mt-1 text-[11px] font-medium text-amber-700">{s.waitingShort}</div>
                        ) : c.ownerName && c.ownerUserId !== user.id ? (
                          <div className="mt-1 text-[11px] text-zinc-400">{c.ownerName}</div>
                        ) : null}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <section className={cn("flex min-h-0 min-w-0 flex-col", !chat && "hidden md:flex")}>
          {!chat ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-zinc-50 p-8 text-sm text-zinc-500">
              <span className="grid size-12 place-items-center rounded-full bg-white ring-1 ring-zinc-200">
                <Icon name="whatsapp" className="size-5 text-emerald-600" />
              </span>
              {s.pickChat}
            </div>
          ) : (
            <>
              <ChatRefresher />
              <ChatHeader chat={chat} s={s} locale={locale} canDelete={canDelete} backHref={listHref({})} />

              <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto bg-zinc-50 px-4 py-4 sm:px-6">
                <div className="space-y-1.5">
                  {chat.messages.map((msg, i) => {
                    const out = msg.direction === "outbound";
                    const day = dayLabel(new Date(msg.createdAt), s, locale);
                    const prevDay = i > 0 ? dayLabel(new Date(chat.messages[i - 1]!.createdAt), s, locale) : null;
                    return (
                      <div key={msg.id}>
                        {day !== prevDay ? <div className="py-3 text-center text-[11px] font-medium text-zinc-400">{day}</div> : null}
                        <div className={cn("flex", out ? "justify-end" : "justify-start")}>
                          <div
                            className={cn(
                              "max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                              out ? "rounded-se-md bg-brand-700 text-[#f4eff1]" : "rounded-ss-md bg-white text-zinc-900 ring-1 ring-zinc-200/70",
                              msg.status === "failed" && "ring-2 ring-red-300",
                            )}
                          >
                            <p dir="auto" className="break-words whitespace-pre-line">{msg.body}</p>
                            <div className={cn("mt-1 flex items-center justify-end gap-1.5 text-[10px]", out ? "text-brand-300" : "text-zinc-400")}>
                              {out && msg.sentByName ? <span>{msg.sentByName === user.fullName ? s.you : msg.sentByName}</span> : null}
                              <span>{clockFmt.format(new Date(msg.createdAt))}</span>
                              {out && s.statuses[msg.status] ? <span>· {s.statuses[msg.status]}</span> : null}
                              {canDelete ? (
                                <ActionForm
                                  action={deleteChatMessageAction}
                                  inline
                                  submitLabel={s.deleteMessage}
                                  submitVariant="ghost"
                                  confirm={s.deleteMessageConfirm}
                                  className={cn(
                                    "[&_button]:h-auto [&_button]:px-1 [&_button]:py-0 [&_button]:text-[10px] [&_button:hover]:text-red-500",
                                    out ? "[&_button]:text-brand-300" : "[&_button]:text-zinc-400",
                                  )}
                                >
                                  <input type="hidden" name="messageId" value={msg.id} />
                                </ActionForm>
                              ) : null}
                            </div>
                            {msg.error ? <p className="mt-1 text-xs text-red-400">{msg.error}</p> : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <footer className="space-y-2.5 border-t border-zinc-200 bg-white px-4 py-3 sm:px-5">
                {!chat.configured ? (
                  <Alert tone="amber">{s.notConfigured}</Alert>
                ) : !chat.canWrite ? (
                  <p className="text-sm text-zinc-500">{s.readOnly}</p>
                ) : chat.windowOpen && chat.windowEndsAt ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                    <span title={s.windowOpen.replace("{time}", formatDateTime(chat.windowEndsAt, locale))} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      {s.freeFor.replace("{time}", timeLeft(chat.windowEndsAt, locale))}
                    </span>
                    {quick ? (
                      <QuickReplies
                        slotsText={quick.slotsText}
                        listings={quick.listings}
                        labels={{ slots: s.quickSlots, noSlots: s.quickNoSlots, listing: s.quickListing, search: s.quickSearch, none: s.quickNone, match: s.quickMatch, close: s.quickClose }}
                      />
                    ) : null}
                    </div>
                    <ActionForm action={sendChatTextAction} submitLabel={s.send} resetOnSuccess>
                      <input type="hidden" name="conversationId" value={chat.id} />
                      <TextAreaField name="body" label={s.message} rows={3} fieldClassName="[&_label]:sr-only" />
                    </ActionForm>
                    {company ? <RespectNote text={s.respectNote.replace("{company}", company.legalName.replace(/\.+$/, ""))} /> : null}
                  </>
                ) : (
                  <>
                    <Alert tone="blue">{s.windowClosed}</Alert>
                    {company ? <RespectNote text={s.respectNote.replace("{company}", company.legalName.replace(/\.+$/, ""))} /> : null}
                    {templatesError ? (
                      <Alert tone="red">{s.templatesError.replace("{error}", templatesError)}</Alert>
                    ) : templates.length === 0 ? (
                      <p className="text-sm text-zinc-500">{s.noTemplates}</p>
                    ) : (
                      <TemplateForm
                        conversationId={chat.id}
                        templates={templates}
                        defaults={[firstName(chat.fullName ?? chat.profileName), firstName(user.fullName)]}
                        labels={{ template: s.template, choose: s.chooseTemplate, field: s.field, send: s.sendTemplate }}
                      />
                    )}
                  </>
                )}
              </footer>
            </>
          )}
        </section>

        {chat ? (
          <aside className="hidden min-h-0 space-y-4 overflow-y-auto border-s border-zinc-200 bg-zinc-50/60 p-4 xl:block">
            <ChatReview chat={chat} m={m} />
            {chat.leadId ? <ClientCard leadId={chat.leadId} user={user} m={m} locale={locale} /> : <p className="text-sm text-zinc-500">{s.noLead}</p>}
          </aside>
        ) : null}
      </div>
    </>
  );
}

type Chat = NonNullable<Awaited<ReturnType<typeof getChat>>>;

/** Guard: the AI's summary of the chat and anything flagged for a manager. */
function ChatReview({ chat, m }: { chat: Chat; m: Messages }) {
  const flags = (chat.flags as unknown as GuardFlag[] | null) ?? [];
  if (!chat.summary && flags.length === 0) return null;
  const label = "text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase";
  return (
    <div className="space-y-3">
      {flags.length > 0 ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
          <div className={cn(label, "text-rose-700")}>{m.calls.textsFlags}</div>
          <ul className="mt-1.5 space-y-1.5 text-sm text-rose-900">
            {flags.map((f, i) => (
              <li key={i}>
                <span className="font-medium">{flagLabel(f.kind, m)}:</span> {f.note}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {chat.summary ? (
        <div>
          <div className={label}>{m.calls.aiSummary}</div>
          <p className="mt-1 text-sm whitespace-pre-line text-zinc-700">{chat.summary}</p>
        </div>
      ) : null}
    </div>
  );
}

function Initials({ name, dark = false }: { name: string; dark?: boolean }) {
  const letters = /^\+?\d/.test(name)
    ? "#"
    : name
        .split(/\s+/)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold", dark ? "bg-white/10 text-white" : "bg-brand-50 text-brand-700 ring-1 ring-brand-100")}>
      {letters}
    </span>
  );
}

function ChatHeader({ chat, s, locale, canDelete, backHref }: { chat: Chat; s: Messages["social"]; locale: Locale; canDelete: boolean; backHref: string }) {
  const name = chat.fullName ?? chat.profileName ?? chat.phone;
  const country = phoneCountry(chat.phone);
  const tel = dialDigits(chat.phone);
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-medium text-brand-700 hover:bg-zinc-100";
  return (
    <header className="flex flex-wrap items-center gap-3 bg-brand-700 px-4 py-3 text-[#f4eff1] sm:px-5">
      <Link href={backHref} className="text-sm text-brand-300 md:hidden">
        <span aria-hidden className="inline-block rtl:-scale-x-100">←</span> {s.back}
      </Link>
      <span className="hidden sm:block">
        <Initials name={name} dark />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{name}</div>
        <div className="truncate text-xs text-brand-300">
          <span dir="ltr">+{chat.phone.replace(/^\+/, "")}</span>
          {country ? ` · ${countryFlag(country)} ${countryName(country, locale)}` : ""}
        </div>
      </div>
      {chat.awaitingDirector ? <Badge tone="amber">{s.waitingShort}</Badge> : null}
      {tel ? (
        <a href={`tel:+${tel}`} className={btn}>
          <Icon name="phone" className="size-3.5" /> <span className="hidden sm:inline">{s.call}</span>
        </a>
      ) : null}
      {chat.leadId ? (
        <Link href={`/${locale}/leads/${chat.leadId}`} className={btn}>
          <span className="hidden sm:inline">{s.openLead}</span>
          <Icon name="leads" className="size-3.5 sm:hidden" />
          <span aria-hidden className="hidden rtl:-scale-x-100 sm:inline-block">→</span>
        </Link>
      ) : null}
      {canDelete ? (
        <ActionForm
          action={deleteChatAction}
          inline
          submitLabel={s.deleteChat}
          submitVariant="ghost"
          confirm={s.deleteChatConfirm}
          className="[&_button]:text-brand-300 [&_button:hover]:bg-white/10 [&_button:hover]:text-white"
        >
          <input type="hidden" name="conversationId" value={chat.id} />
        </ActionForm>
      ) : null}
    </header>
  );
}

/** The client beside the chat: what they want, the next task and the last call, without opening the lead. */
async function ClientCard({ leadId, user, m, locale }: { leadId: string; user: CurrentUser; m: Messages; locale: Locale }) {
  const s = m.social;
  const lead = await getLead(user, leadId).catch(() => null);
  if (!lead) return <p className="text-sm text-zinc-500">{s.noLead}</p>;
  const [communities, activities, calls] = await Promise.all([listCommunities(), listActivities({ leadId }, 30), listCalls(user, { leadId, limit: 1 })]);
  const name = locale === "ar" && lead.fullNameAr ? lead.fullNameAr : lead.fullName;
  const range = (min: string | number | null, max: string | number | null, show: (v: string | number) => string) =>
    min === null && max === null ? "—" : min !== null && max !== null && String(min) !== String(max) ? `${show(min)} – ${show(max)}` : show((min ?? max)!);
  const areas = communities.filter((c) => lead.communityIds?.includes(c.id)).map((c) => (locale === "ar" && c.nameAr ? c.nameAr : c.name));
  const next = activities.filter((a) => !a.completedAt && a.dueAt).sort((a, b) => a.dueAt!.getTime() - b.dueAt!.getTime())[0];
  const call = calls[0];
  const label = "text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase";
  return (
    <div className="space-y-5">
      <div>
        <div className={label}>{s.client}</div>
        <div className="mt-1.5 font-display text-xl font-medium text-zinc-900">{name}</div>
        <div className="mt-1.5">
          <Badge tone={leadTone(lead.status)}>{m.enums.leadStatus[lead.status]}</Badge>
        </div>
      </div>
      <dl className="space-y-2 text-sm">
        {[
          [m.leads.budget, range(lead.budgetMin, lead.budgetMax, (v) => formatAedCompact(v, locale))],
          [m.leads.bedrooms, range(lead.bedroomsMin, lead.bedroomsMax, (v) => (Number(v) === 0 ? m.listings.studio : formatNumber(v, locale)))],
          [m.leads.communities, areas.length ? areas.join(", ") : "—"],
          [m.leads.finance, lead.finance ? m.enums.finance[lead.finance] : "—"],
          [m.leads.source, m.enums.leadSource[lead.source]],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-zinc-500">{k}</dt>
            <dd className="text-end font-medium text-zinc-900">{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <div className={label}>{s.next}</div>
        {next ? (
          <div className={cn("mt-2 rounded-lg border px-3 py-2", next.dueAt! < new Date() ? "border-red-200 bg-red-50/60" : "border-amber-200 bg-amber-50/60")}>
            <div className="text-sm font-medium text-zinc-900">
              <bdi>{next.subject ?? m.enums.activityType[next.type]}</bdi>
            </div>
            <div className="text-xs text-zinc-500">
              {formatDateTime(next.dueAt!, locale)}
              {next.dueAt! < new Date() ? ` · ${s.overdue}` : ""}
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-zinc-500">{s.noNext}</p>
        )}
      </div>
      {call?.summary ? (
        <div>
          <div className={label}>
            {s.lastCall} · {formatDateTime(call.startedAt, locale)}
          </div>
          <p dir="auto" className="mt-1.5 text-sm leading-6 whitespace-pre-line text-zinc-700">{call.summary}</p>
        </div>
      ) : null}
    </div>
  );
}

function dayLabel(d: Date, s: Messages["social"], locale: Locale) {
  const key = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  const now = new Date();
  if (key(d) === key(now)) return s.today;
  if (key(d) === key(new Date(now.getTime() - 86_400_000))) return s.yesterday;
  return d.toLocaleDateString(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric", timeZone: "Asia/Dubai" });
}

/** "2m", "5h", "3d" for the chat list. */
function shortAgo(d: Date, locale: Locale) {
  const min = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60_000));
  const n = (v: number) => formatNumber(v, locale);
  if (min < 60) return locale === "ar" ? `${n(min)} د` : `${n(min)}m`;
  if (min < 1440) return locale === "ar" ? `${n(Math.floor(min / 60))} س` : `${n(Math.floor(min / 60))}h`;
  return locale === "ar" ? `${n(Math.floor(min / 1440))} ي` : `${n(Math.floor(min / 1440))}d`;
}

/** "23h 18m" left of the free-reply window. */
function timeLeft(until: Date, locale: Locale) {
  const min = Math.max(0, Math.floor((until.getTime() - Date.now()) / 60_000));
  const h = Math.floor(min / 60);
  const n = (v: number) => formatNumber(v, locale);
  return locale === "ar" ? `${n(h)} س ${n(min % 60)} د` : `${n(h)}h ${n(min % 60)}m`;
}

/** A standing reminder under the message box: agents write as the company. */
function RespectNote({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-1.5 text-[11px] leading-4 text-zinc-500">
      <Icon name="hand" className="mt-px size-3 shrink-0 text-brand-600" />
      {text}
    </p>
  );
}
