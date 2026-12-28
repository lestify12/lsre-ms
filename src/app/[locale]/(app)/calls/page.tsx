import Link from "next/link";
import { deleteCallAction, summarizeCallAction } from "@/actions/calls";
import { CallConversation, CallTranscript } from "@/components/call-conversation";
import { CallPlayer } from "@/components/call-player";
import { CallSuggestions } from "@/components/calls-table";
import { CallsTextsSwitch, flagLabel, SmsFlagChips } from "@/components/sms-thread";
import { ActionForm } from "@/components/form";
import { Avatar, Badge, cn, Empty } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/en";
import { getI18n } from "@/i18n/server";
import { canSeeGuard } from "@/lib/services/guard";
import { requireUser } from "@/lib/auth/session";
import { searchParam } from "@/lib/search-params";
import { callAiServices } from "@/lib/services/call-ai";
import { listCalls, type CallRow } from "@/lib/services/calls";
import { leadTone } from "@/lib/tones";

// Per-user data with no route params: render on request (the (app) loading screen shows meanwhile).
export const instant = false;

const TZ = "Asia/Dubai";

function duration(sec: number) {
  const m = Math.floor(sec / 60);
  return `${m}:${String(sec % 60).padStart(2, "0")}`;
}

function dubaiDay(d: Date) {
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}

function Direction({ call, m }: { call: CallRow; m: Messages }) {
  const inbound = call.direction === "inbound";
  return (
    <span className={inbound ? "text-emerald-700" : "text-blue-700"}>
      <span aria-hidden className="inline-block rtl:-scale-x-100">
        {inbound ? "↙" : "↗"}
      </span>{" "}
      {inbound ? m.calls.incoming : m.calls.outgoing}
    </span>
  );
}

export default async function CallsPage({ searchParams }: PageProps<"/[locale]/calls">) {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  const sp = await searchParams;
  const q = searchParam(sp, "q")?.slice(0, 100);
  const rawView = searchParam(sp, "view");
  const view = rawView === "nolead" || rawView === "mine" ? rawView : "all";
  const seesOthers = user.role === "admin" || user.role === "management" || user.role === "sales_manager";
  const calls = await listCalls(user, { q, noLead: view === "nolead", mine: view === "mine" });
  const picked = searchParam(sp, "c");
  const selected = calls.find((c) => c.id === picked) ?? calls[0] ?? null;

  const base = `/${locale}/calls`;
  const href = (extra: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ view: view === "all" ? undefined : view, q, ...extra }).filter(([, v]) => v) as [string, string][])}`;

  const now = new Date();
  const today = dubaiDay(now);
  const yesterday = dubaiDay(new Date(now.getTime() - 86_400_000));
  const dayLabel = (day: string) =>
    day === today
      ? t.today
      : day === yesterday
        ? t.yesterday
        : new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "ar" ? "ar-AE" : "en-GB", { weekday: "short", day: "numeric", month: "short" });
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(locale === "ar" ? "ar-AE" : "en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

  const groups: { day: string; calls: CallRow[] }[] = [];
  for (const c of calls) {
    const day = dubaiDay(new Date(c.startedAt));
    const last = groups.at(-1);
    if (last?.day === day) last.calls.push(c);
    else groups.push({ day, calls: [c] });
  }

  const tabs = [
    ["all", t.tabAll],
    ["nolead", t.tabNoLead],
    ...(seesOthers ? [["mine", t.tabMine] as const] : []),
  ] as const;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <CallsTextsSwitch current="calls" locale={locale} m={m} guard={canSeeGuard(user)} />
          <h1 className="font-display text-2xl font-medium text-zinc-900">{t.title}</h1>
          <p className="mt-0.5 text-sm text-zinc-500">{t.pageHelp}</p>
        </div>
        {user.role === "admin" ? (
          <Link href={`${base}/phones`} className="inline-flex h-9 items-center rounded-lg border border-zinc-200 bg-white px-3.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50">
            {t.managePhones}
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_26rem] xl:grid-cols-[minmax(0,1fr)_30rem]">
        <section className={cn("overflow-hidden rounded-xl border border-zinc-200 bg-white", picked && "max-lg:hidden")}>
          <div className="flex flex-wrap items-center gap-2.5 border-b border-zinc-100 p-3">
            <form action={base} className="min-w-56 flex-1">
              {view !== "all" ? <input type="hidden" name="view" value={view} /> : null}
              <input
                name="q"
                defaultValue={q ?? ""}
                placeholder={t.searchHint}
                aria-label={m.common.search}
                className="block h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none"
              />
            </form>
            <nav className="flex gap-0.5 rounded-lg bg-zinc-100 p-0.5 text-xs">
              {tabs.map(([key, label]) => (
                <Link
                  key={key}
                  href={href({ view: key === "all" ? undefined : key })}
                  aria-current={key === view ? "page" : undefined}
                  className={cn("rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap", key === view ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900")}
                >
                  {label}
                </Link>
              ))}
            </nav>
          </div>

          {calls.length === 0 ? (
            <div className="p-4">
              <Empty>{q || view !== "all" ? t.noMatch : t.none}</Empty>
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.day}>
                <div className="px-4 pt-3 pb-1 text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase">{dayLabel(g.day)}</div>
                <ul className="divide-y divide-zinc-100">
                  {g.calls.map((c) => {
                    const name = c.leadName ?? t.unknown;
                    const active = c.id === selected?.id;
                    return (
                      <li key={c.id}>
                        <Link
                          href={href({ c: c.id })}
                          scroll={false}
                          className={cn(
                            "flex items-start gap-3 px-4 py-3 hover:bg-zinc-50",
                            active && "lg:bg-brand-50 lg:shadow-[inset_3px_0_0_var(--color-brand-700)] lg:rtl:shadow-[inset_-3px_0_0_var(--color-brand-700)]",
                          )}
                        >
                          <Avatar name={c.leadName ?? "?"} size="lg" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <bdi className="truncate text-sm font-semibold text-zinc-900">{name}</bdi>
                              <span className="shrink-0 text-xs text-zinc-500 tabular-nums">
                                {clock(c.startedAt)} · {duration(c.durationSec)}
                              </span>
                            </div>
                            <div className="text-xs">
                              <Direction call={c} m={m} />
                              {seesOthers ? <span className="text-zinc-500"> · {c.agentName}</span> : null}
                              {!c.leadId ? (
                                <span className="text-zinc-500">
                                  {" · "}
                                  <span dir="ltr">{c.phone}</span>
                                </span>
                              ) : null}
                            </div>
                            {c.flags.length > 0 ? (
                              <div className="mt-1">
                                <SmsFlagChips flags={c.flags} m={m} />
                              </div>
                            ) : null}
                            <p className="mt-0.5 truncate text-xs text-zinc-500">
                              {c.summary ?? (c.status === "no_recording" ? t.notRecorded : c.status === "stored" ? t.summaryPending : "")}
                            </p>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </section>

        <aside className={cn("overflow-hidden rounded-xl border border-zinc-200 bg-white lg:sticky lg:top-4", picked ? "block" : "hidden lg:block")}>
          {selected ? (
            <CallPreview call={selected} m={m} locale={locale} back={href({})} canDelete={user.role === "admin"} showAgent={seesOthers} clock={clock} dayLabel={dayLabel} />
          ) : (
            <p className="p-6 text-sm text-zinc-500">{t.pick}</p>
          )}
        </aside>
      </div>
    </>
  );
}

function CallPreview({
  call: c,
  m,
  locale,
  back,
  canDelete,
  showAgent,
  clock,
  dayLabel,
}: {
  call: CallRow;
  m: Messages;
  locale: Locale;
  back: string;
  canDelete: boolean;
  showAgent: boolean;
  clock: (iso: string) => string;
  dayLabel: (day: string) => string;
}) {
  const t = m.calls;
  const ai = callAiServices();
  const summariesOn = ai.groq || ai.openai;
  const label = "text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase";
  const darkBtn = "inline-flex h-8 items-center rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20";
  const digits = c.phone.replace(/\D/g, "");
  return (
    <>
      <div className="bg-brand-700 px-5 py-4 text-white">
        <Link href={back} className="mb-2 inline-block text-xs text-white/60 hover:text-white lg:hidden">
          <span aria-hidden className="inline-block rtl:-scale-x-100">
            ←
          </span>{" "}
          {t.title}
        </Link>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-semibold">
              {(c.leadName ?? "?")
                .split(/\s+/)
                .map((w) => w[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </span>
            <div className="min-w-0">
              <bdi className="block truncate font-display text-xl">{c.leadName ?? t.unknown}</bdi>
              <div className="text-xs text-white/60">
                {c.direction === "inbound" ? t.incoming : t.outgoing} · {dayLabel(dubaiDay(new Date(c.startedAt)))} {clock(c.startedAt)} · {duration(c.durationSec)}
                {showAgent ? ` · ${c.agentName}` : ""}
              </div>
              <div className="text-xs text-white/60" dir="ltr">
                {c.phone}
              </div>
            </div>
          </div>
          {c.leadStatus ? <Badge tone={leadTone(c.leadStatus)}>{m.enums.leadStatus[c.leadStatus]}</Badge> : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={`tel:${c.phone}`} className={darkBtn}>
            {t.callBack}
          </a>
          {c.leadId ? (
            <>
              <Link href={`/${locale}/whatsapp?lead=${c.leadId}`} className={darkBtn}>
                {t.whatsapp}
              </Link>
              <Link href={`/${locale}/leads/${c.leadId}`} className={darkBtn}>
                {t.openLead}
              </Link>
            </>
          ) : digits ? (
            <Link href={`/${locale}/leads/new?phone=${encodeURIComponent(c.phone)}`} className="inline-flex h-8 items-center rounded-lg bg-white px-3 text-xs font-semibold text-brand-700 hover:bg-white/90">
              + {t.saveAsLead}
            </Link>
          ) : null}
        </div>
      </div>

      <div className="border-b border-zinc-100 bg-zinc-50 px-5 py-3">
        {c.status === "no_recording" ? (
          <span className="text-xs text-zinc-500">{t.notRecorded}</span>
        ) : c.canHear ? (
          <CallPlayer key={c.id} src={`/api/calls/recordings/${c.id}/audio`} louderLabel={t.louder} />
        ) : (
          <span className="text-xs text-zinc-500">{t.noAccess}</span>
        )}
      </div>

      <div className="space-y-5 p-5">
        <div>
          <div className={label}>{t.summaryLabel}</div>
          {c.summary ? (
            <p className="mt-1.5 text-sm leading-6 whitespace-pre-line text-zinc-800" dir="auto">
              {c.summary}
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-zinc-500">{c.status === "stored" && c.canHear ? t.summaryPending : t.noSummary}</p>
          )}
          {summariesOn && c.status === "stored" && c.canHear && (!c.summary || (c.transcript && !c.conversation)) ? (
            <ActionForm
              action={summarizeCallAction}
              inline
              submitLabel={c.summary ? t.makeConversation : t.summarize}
              pendingLabel={c.summary ? t.converting : t.summarizing}
              submitVariant="secondary"
              className="mt-2"
            >
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="recordingId" value={c.id} />
            </ActionForm>
          ) : null}
          <CallSuggestions call={c} m={m} locale={locale} summariesOn={summariesOn} />
          {c.flags.length > 0 ? (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
              <div className={cn(label, "text-rose-700")}>{t.textsFlags}</div>
              <ul className="mt-1.5 space-y-1.5 text-sm text-rose-900">
                {c.flags.map((f, i) => (
                  <li key={i}>
                    <span className="font-medium">{flagLabel(f.kind, m)}:</span> {f.note}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        {c.conversation?.length ? (
          <div>
            <div className={label}>
              {t.conversation} · {c.conversation.length}
            </div>
            <CallConversation key={c.id} recordingId={c.id} turns={c.conversation} agent={c.agentName} client={c.leadName ?? t.client} />
            <p className="mt-1.5 text-[11px] text-zinc-400">{t.conversationNote}</p>
          </div>
        ) : c.transcript ? (
          <div>
            <div className={label}>{t.transcript}</div>
            <CallTranscript key={c.id} recordingId={c.id} text={c.transcript} en={c.transcriptEn} />
          </div>
        ) : null}

        {canDelete ? (
          <div className="border-t border-zinc-100 pt-3">
            <ActionForm action={deleteCallAction} inline submitLabel={t.deleteCall} submitVariant="ghost" confirm={t.deleteCallConfirm}>
              <input type="hidden" name="recordingId" value={c.id} />
            </ActionForm>
          </div>
        ) : null}
      </div>
    </>
  );
}
