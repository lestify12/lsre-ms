import Link from "next/link";
import { Badge, Card, cn, LinkButton, NoAccess, PageHeader, type Tone } from "@/components/ui";
import { fmt, intlLocale } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { PostStatus } from "@/lib/db-types";
import { addDays, addMonths, formatDay, todayInDubai } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { canViewContent, listCalendarPosts, listUndatedPosts, POST_PLATFORMS, POST_STATUSES, type PostPlatform } from "@/lib/services/marketing/content";
import { postTone } from "@/lib/tones";
import { PlatformTag, Tabs, toDubaiInput } from "../_ui";

const VIEWS = ["month", "week", "day"] as const;
type View = (typeof VIEWS)[number];

const CHIP: Record<Tone, string> = {
  gray: "border-zinc-200 bg-zinc-50 text-zinc-700",
  green: "border-emerald-200 bg-emerald-50 text-emerald-800",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  red: "border-rose-200 bg-rose-50 text-rose-800",
  blue: "border-blue-200 bg-blue-50 text-blue-800",
  teal: "border-teal-200 bg-teal-50 text-teal-800",
};

/** Monday-based weekday index of a 'YYYY-MM-DD' date (0 = Monday). */
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
const dubaiMidnight = (day: string) => new Date(`${day}T00:00:00+04:00`);

export default async function PlannerPage({ searchParams }: PageProps<"/[locale]/marketing/planner">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!canViewContent(user)) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.planner;
  const sp = await searchParams;
  const viewRaw = searchParam(sp, "view");
  const view: View = VIEWS.includes(viewRaw as View) ? (viewRaw as View) : "month";
  const dateRaw = searchParam(sp, "date");
  const today = todayInDubai();
  const anchor = dateRaw && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) && !Number.isNaN(Date.parse(dateRaw)) ? dateRaw : today;
  const statusRaw = searchParam(sp, "status");
  const status = POST_STATUSES.includes(statusRaw as PostStatus) ? (statusRaw as PostStatus) : undefined;
  const platformRaw = searchParam(sp, "platform");
  const platform = POST_PLATFORMS.includes(platformRaw as PostPlatform) ? (platformRaw as PostPlatform) : undefined;

  // Visible range of days.
  let start: string;
  let days: number;
  let prev: string;
  let next: string;
  if (view === "month") {
    const first = `${anchor.slice(0, 7)}-01`;
    start = addDays(first, -weekday(first));
    days = 42;
    prev = addMonths(first, -1);
    next = addMonths(first, 1);
  } else if (view === "week") {
    start = addDays(anchor, -weekday(anchor));
    days = 7;
    prev = addDays(start, -7);
    next = addDays(start, 7);
  } else {
    start = anchor;
    days = 1;
    prev = addDays(anchor, -1);
    next = addDays(anchor, 1);
  }
  const end = addDays(start, days);
  const [posts, undated] = await Promise.all([
    listCalendarPosts(user, dubaiMidnight(start), dubaiMidnight(end), { status, platform }),
    listUndatedPosts(user),
  ]);
  const byDay = new Map<string, typeof posts>();
  for (const p of posts) {
    const when = toDubaiInput(p.publishedAt ?? p.scheduledAt);
    const key = when.slice(0, 10);
    byDay.set(key, [...(byDay.get(key) ?? []), p]);
  }

  const base = `/${locale}/marketing/planner`;
  const query = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const merged = { view, date: anchor, status, platform, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    return `${base}?${q.toString()}`;
  };
  const il = intlLocale(locale);
  const heading =
    view === "month"
      ? new Intl.DateTimeFormat(il, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${anchor}T00:00:00Z`))
      : view === "week"
        ? `${formatDay(start, locale)} – ${formatDay(addDays(start, 6), locale)}`
        : new Intl.DateTimeFormat(il, { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${anchor}T00:00:00Z`));
  const weekdays = t.weekdays.split(",");
  const time = (p: (typeof posts)[number]) => toDubaiInput(p.publishedAt ?? p.scheduledAt).slice(11, 16);

  const chip = (p: (typeof posts)[number], compact: boolean) => (
    <Link
      key={p.id}
      href={`/${locale}/marketing/posts/${p.id}`}
      title={`${p.title} · ${mk.enums.postStatus[p.status]}`}
      className={cn("block rounded-md border px-1.5 py-1 text-xs hover:brightness-95", CHIP[postTone(p.status)])}
    >
      <span className="flex items-center gap-1">
        <span className="tabular-nums opacity-75">{time(p)}</span>
        {p.platforms.map((pl) => (
          <PlatformTag key={pl} platform={pl} m={m} iconOnly />
        ))}
      </span>
      <span className={cn("block font-medium", compact && "truncate")}>{p.title}</span>
      {!compact ? <span className="block opacity-75">{mk.enums.postStatus[p.status]} · {p.authorName}</span> : null}
    </Link>
  );

  return (
    <>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={can(user, "manageMarketingContent") ? <LinkButton href={`/${locale}/marketing/posts/new`}>{t.newPost}</LinkButton> : null}
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <LinkButton href={query({ date: prev })} variant="secondary" size="sm" aria-label={t.previous}>
            <span aria-hidden className="rtl:rotate-180">‹</span>
          </LinkButton>
          <LinkButton href={query({ date: today })} variant="secondary" size="sm">{t.today}</LinkButton>
          <LinkButton href={query({ date: next })} variant="secondary" size="sm" aria-label={t.next}>
            <span aria-hidden className="rtl:rotate-180">›</span>
          </LinkButton>
          <h2 className="ms-2 text-lg font-semibold text-zinc-900">{heading}</h2>
        </div>
        <Tabs label={t.title} items={VIEWS.map((v) => ({ href: query({ view: v }), label: t.views[v], active: v === view }))} />
      </div>

      <form action={base} className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="date" value={anchor} />
        <select name="status" defaultValue={status ?? ""} aria-label={mk.leads.status} className="h-9 rounded-md border border-zinc-300 bg-white px-2">
          <option value="">{t.anyStatus}</option>
          {POST_STATUSES.map((s) => (
            <option key={s} value={s}>{mk.enums.postStatus[s]}</option>
          ))}
        </select>
        <select name="platform" defaultValue={platform ?? ""} aria-label={mk.campaigns.platform} className="h-9 rounded-md border border-zinc-300 bg-white px-2">
          <option value="">{t.anyPlatform}</option>
          {POST_PLATFORMS.map((p) => (
            <option key={p} value={p}>{mk.platform[p]}</option>
          ))}
        </select>
        <button type="submit" className="h-9 rounded-md bg-zinc-900 px-3 font-medium text-white">{mk.filter}</button>
        {status || platform ? (
          <Link href={query({ status: "", platform: "" })} className="flex h-9 items-center rounded-md px-3 text-zinc-600 hover:bg-zinc-100">{mk.clear}</Link>
        ) : null}
      </form>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          {view === "month" ? (
            <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
              <div className="grid min-w-[44rem] grid-cols-7 border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500">
                {weekdays.map((d) => (
                  <div key={d} className="px-2 py-2">{d}</div>
                ))}
              </div>
              <div className="grid min-w-[44rem] grid-cols-7">
                {Array.from({ length: days }, (_, i) => {
                  const day = addDays(start, i);
                  const inMonth = day.slice(0, 7) === anchor.slice(0, 7);
                  const list = byDay.get(day) ?? [];
                  return (
                    <div key={day} className={cn("min-h-28 border-e border-b border-zinc-100 p-1.5 [&:nth-child(7n)]:border-e-0", !inMonth && "bg-zinc-50/70")}>
                      <Link
                        href={query({ view: "day", date: day })}
                        className={cn(
                          "mb-1 inline-grid size-6 place-items-center rounded-full text-xs tabular-nums hover:bg-zinc-100",
                          day === today ? "bg-zinc-900 font-semibold text-white hover:bg-zinc-800" : inMonth ? "text-zinc-700" : "text-zinc-400",
                        )}
                      >
                        {Number(day.slice(8))}
                      </Link>
                      <div className="space-y-1">
                        {list.slice(0, 3).map((p) => chip(p, true))}
                        {list.length > 3 ? (
                          <Link href={query({ view: "day", date: day })} className="block px-1 text-xs text-zinc-500 hover:underline">
                            {fmt(t.more, { n: list.length - 3 })}
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : view === "week" ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
              {Array.from({ length: 7 }, (_, i) => {
                const day = addDays(start, i);
                const list = byDay.get(day) ?? [];
                return (
                  <div key={day} className={cn("min-h-48 rounded-xl border bg-white p-2", day === today ? "border-zinc-900" : "border-zinc-200")}>
                    <Link href={query({ view: "day", date: day })} className="mb-2 block text-xs font-medium text-zinc-600 hover:underline">
                      {weekdays[i]} {Number(day.slice(8))}
                    </Link>
                    <div className="space-y-1.5">{list.map((p) => chip(p, false))}</div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Card>
              {(byDay.get(anchor) ?? []).length === 0 ? (
                <p className="text-sm text-zinc-500">{t.noPosts}</p>
              ) : (
                <ul className="divide-y divide-zinc-100">
                  {(byDay.get(anchor) ?? []).map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
                      <span className="w-12 text-sm tabular-nums text-zinc-500">{time(p)}</span>
                      <Link href={`/${locale}/marketing/posts/${p.id}`} className="min-w-0 flex-1 font-medium text-zinc-900 hover:underline">{p.title}</Link>
                      <span className="flex gap-1">
                        {p.platforms.map((pl) => (
                          <PlatformTag key={pl} platform={pl} m={m} />
                        ))}
                      </span>
                      <Badge tone={postTone(p.status)}>{mk.enums.postStatus[p.status]}</Badge>
                      <span className="text-xs text-zinc-500">{p.authorName}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span>{t.legend}:</span>
            {POST_STATUSES.map((s) => (
              <span key={s} className={cn("rounded border px-1.5 py-0.5", CHIP[postTone(s)])}>{mk.enums.postStatus[s]}</span>
            ))}
          </div>
        </div>

        <Card title={t.unscheduled}>
          {undated.length === 0 ? (
            <p className="text-sm text-zinc-500">{t.noUnscheduled}</p>
          ) : (
            <ul className="space-y-2">
              {undated.map((p) => (
                <li key={p.id}>
                  <Link href={`/${locale}/marketing/posts/${p.id}`} className="block rounded-md border border-zinc-200 p-2 hover:border-zinc-400">
                    <span className="block truncate text-sm font-medium text-zinc-900">{p.title}</span>
                    <span className="mt-1 flex items-center gap-1.5">
                      <Badge tone={postTone(p.status)}>{mk.enums.postStatus[p.status]}</Badge>
                      {p.platforms.map((pl) => (
                        <PlatformTag key={pl} platform={pl} m={m} iconOnly />
                      ))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
