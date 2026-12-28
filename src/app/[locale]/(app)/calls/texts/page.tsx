import Link from "next/link";
import { Avatar, Badge, cn, Empty } from "@/components/ui";
import { CallsTextsSwitch, flagLabel, SmsBubbles, SmsFlagChips } from "@/components/sms-thread";
import { getI18n } from "@/i18n/server";
import { canSeeGuard } from "@/lib/services/guard";
import { requireUser } from "@/lib/auth/session";
import { searchParam } from "@/lib/search-params";
import { listSmsThreads, smsMessagesFor } from "@/lib/services/sms";

// Per-user data: render on request.
export const instant = false;

const TZ = "Asia/Dubai";

export default async function TextsPage({ searchParams }: PageProps<"/[locale]/calls/texts">) {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  const sp = await searchParams;
  const q = searchParam(sp, "q")?.slice(0, 100);
  const rawView = searchParam(sp, "view");
  const view = rawView === "flagged" || rawView === "waiting" || rawView === "mine" ? rawView : "all";
  const seesOthers = user.role === "admin" || user.role === "management" || user.role === "sales_manager";
  const threads = await listSmsThreads(user, { q, flagged: view === "flagged", waiting: view === "waiting", mine: view === "mine" });
  const picked = searchParam(sp, "t");
  const selected = threads.find((th) => th.id === picked) ?? threads[0] ?? null;
  const messages = selected ? ((await smsMessagesFor(user, selected.id)) ?? []) : [];

  const base = `/${locale}/calls/texts`;
  const href = (extra: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ view: view === "all" ? undefined : view, q, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const loc = locale === "ar" ? "ar-AE" : "en-GB";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
  const when = (iso: string) =>
    new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }) === today
      ? new Date(iso).toLocaleTimeString(loc, { timeZone: TZ, hour: "2-digit", minute: "2-digit" })
      : new Date(iso).toLocaleDateString(loc, { timeZone: TZ, day: "numeric", month: "short" });

  const tabs = [
    ["all", t.tabAll],
    ["flagged", t.textsTabFlagged],
    ["waiting", t.textsTabWaiting],
    ...(seesOthers ? [["mine", t.tabMine] as const] : []),
  ] as const;
  const label = "text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase";

  return (
    <>
      <div className="mb-5">
        <CallsTextsSwitch current="texts" locale={locale} m={m} guard={canSeeGuard(user)} />
        <h1 className="font-display text-2xl font-medium text-zinc-900">{t.textsTitle}</h1>
        <p className="mt-0.5 text-sm text-zinc-500">{t.textsHelp}</p>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_26rem] xl:grid-cols-[minmax(0,1fr)_30rem]">
        <section className={cn("overflow-hidden rounded-xl border border-zinc-200 bg-white", picked && "max-lg:hidden")}>
          <div className="flex flex-wrap items-center gap-2.5 border-b border-zinc-100 p-3">
            <form action={base} className="min-w-56 flex-1">
              {view !== "all" ? <input type="hidden" name="view" value={view} /> : null}
              <input
                name="q"
                defaultValue={q ?? ""}
                placeholder={t.textsSearch}
                aria-label={m.common.search}
                className="block h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none"
              />
            </form>
            <nav className="flex gap-0.5 rounded-lg bg-zinc-100 p-0.5 text-xs">
              {tabs.map(([key, text]) => (
                <Link
                  key={key}
                  href={href({ view: key === "all" ? undefined : key })}
                  aria-current={key === view ? "page" : undefined}
                  className={cn("rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap", key === view ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900")}
                >
                  {text}
                </Link>
              ))}
            </nav>
          </div>

          {threads.length === 0 ? (
            <div className="p-4">
              <Empty>{q || view !== "all" ? t.textsNoMatch : t.textsNone}</Empty>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {threads.map((th) => {
                const active = th.id === selected?.id;
                return (
                  <li key={th.id}>
                    <Link
                      href={href({ t: th.id })}
                      scroll={false}
                      className={cn(
                        "flex items-start gap-3 px-4 py-3 hover:bg-zinc-50",
                        active && "lg:bg-brand-50 lg:shadow-[inset_3px_0_0_var(--color-brand-700)] lg:rtl:shadow-[inset_-3px_0_0_var(--color-brand-700)]",
                      )}
                    >
                      <Avatar name={th.clientName} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <bdi className="truncate text-sm font-semibold text-zinc-900">{th.clientName}</bdi>
                          <span className="shrink-0 text-xs text-zinc-500 tabular-nums">{when(th.lastMessageAt)}</span>
                        </div>
                        <p className="truncate text-xs text-zinc-500">
                          {seesOthers ? `${th.agentName} · ` : ""}
                          {th.lastDirection === "outbound" ? `${t.textsYou}: ` : ""}
                          <bdi>{th.lastText ?? ""}</bdi>
                        </p>
                        {th.waiting || th.flags.length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {th.waiting ? <Badge tone="amber">{t.textsWaiting}</Badge> : null}
                            <SmsFlagChips flags={th.flags} m={m} />
                          </div>
                        ) : null}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className={cn("overflow-hidden rounded-xl border border-zinc-200 bg-white lg:sticky lg:top-4", picked ? "block" : "hidden lg:block")}>
          {selected ? (
            <>
              <div className="bg-brand-700 px-5 py-4 text-white">
                <Link href={href({})} className="mb-2 inline-block text-xs text-white/60 hover:text-white lg:hidden">
                  <span aria-hidden className="inline-block rtl:-scale-x-100">
                    ←
                  </span>{" "}
                  {t.textsTitle}
                </Link>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <bdi className="block truncate font-display text-xl">{selected.clientName}</bdi>
                    <div className="text-xs text-white/60">
                      <span dir="ltr">{selected.phone}</span>
                      {seesOthers ? ` · ${selected.agentName}` : ""} · {(selected.messageCount === 1 ? t.textsCountOne : t.textsCount.replace("{n}", String(selected.messageCount)))}
                    </div>
                  </div>
                  {selected.leadId ? (
                    <Link
                      href={`/${locale}/leads/${selected.leadId}`}
                      className="inline-flex h-8 shrink-0 items-center rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20"
                    >
                      {t.textsOpenLead}
                    </Link>
                  ) : null}
                </div>
              </div>
              <div className="space-y-4 p-5">
                {selected.waiting ? <Badge tone="amber">{t.textsWaiting}</Badge> : null}
                {selected.flags.length > 0 ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                    <div className={cn(label, "text-rose-700")}>{t.textsFlags}</div>
                    <ul className="mt-1.5 space-y-1.5 text-sm text-rose-900">
                      {selected.flags.map((f, i) => (
                        <li key={i}>
                          <span className="font-medium">{flagLabel(f.kind, m)}:</span> {f.note}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div>
                  <div className={label}>{t.textsSummary}</div>
                  <p className="mt-1 text-sm whitespace-pre-line text-zinc-700">{selected.summary ?? t.textsSummaryPending}</p>
                </div>
                <div>
                  <div className={cn(label, "mb-1")}>{t.textsMessages}</div>
                  <div className="max-h-[32rem] overflow-y-auto rounded-lg border border-zinc-100 p-3">
                    <SmsBubbles messages={messages} locale={locale} m={m} />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="p-6 text-sm text-zinc-500">{t.textsPick}</p>
          )}
        </aside>
      </div>
    </>
  );
}
