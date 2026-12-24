import Link from "next/link";
import { Icon } from "@/components/icons";
import { Pager } from "@/components/pager";
import { Badge, Empty, LinkButton, NoAccess, cn, type Tone } from "@/components/ui";
import type { Messages } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { countryFlag, countryName } from "@/lib/countries";
import { formatAedCompact, formatDay, formatNumber } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { contactPreview, listContacts } from "@/lib/services/contacts";
import { dialDigits } from "@/lib/services/today";
import { dealTone, leadTone } from "@/lib/tones";

/** Lead types and deal roles, folded into the few words agents use. */
const ROLE: Record<string, string> = {
  secondary_buyer: "buyer",
  offplan_buyer: "buyer",
  buyer: "buyer",
  secondary_seller: "seller",
  seller: "seller",
  tenant: "tenant",
  investor: "investor",
  developer: "developer",
  buyer_representative: "agent",
  seller_representative: "agent",
};
const ROLE_TONE: Record<string, Tone> = { buyer: "blue", seller: "amber", tenant: "green", investor: "teal", company: "gray", developer: "gray", agent: "gray" };

function roles(kind: string, raw: string[]): string[] {
  const out = new Set(raw.map((r) => ROLE[r]).filter(Boolean));
  if (kind === "company") out.add("company");
  return [...out].slice(0, 3);
}

/** Green within a week, amber within a month, red after that or never. */
function freshness(at: Date | null): "fresh" | "warm" | "cold" {
  if (!at) return "cold";
  const days = (Date.now() - new Date(at).getTime()) / 86_400_000;
  return days <= 7 ? "fresh" : days <= 30 ? "warm" : "cold";
}

function ago(at: Date, m: Messages, locale: Locale) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 60_000));
  const n = (v: number) => formatNumber(v, locale);
  if (min < 60) return m.leadBoard.justNow;
  if (min < 1440) return m.leadBoard.hoursAgo.replace("{n}", n(Math.floor(min / 60)));
  return m.leadBoard.daysAgo.replace("{n}", n(Math.floor(min / 1440)));
}

function Initials({ name, dark = false, big = false }: { name: string; dark?: boolean; big?: boolean }) {
  const letters = /^[+\d]/.test(name)
    ? "#"
    : name
        .split(/\s+/)
        .filter((w) => !/^caller$/i.test(w))
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase() || "#";
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold",
        big ? "size-12 text-sm" : "size-9 text-xs",
        dark ? "bg-white/10 text-white" : "bg-brand-50 text-brand-700 ring-1 ring-brand-100",
      )}
    >
      {letters}
    </span>
  );
}

export default async function ContactsPage({ searchParams }: PageProps<"/[locale]/contacts">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageContacts");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const q = searchParam(sp, "q");
  const view = searchParam(sp, "view");
  const tab = view === "mine" || view === "companies" ? view : "all";
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const { rows, hasMore } = await listContacts(user, { q, kind: tab === "companies" ? "company" : undefined, mine: tab === "mine", page });
  const selectedId = searchParam(sp, "c") ?? rows[0]?.id;
  const preview = selectedId ? await contactPreview(user, selectedId) : null;

  const base = `/${locale}/contacts`;
  const href = (extra: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ q, view: tab === "all" ? undefined : tab, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const dot = { fresh: "bg-emerald-500", warm: "bg-amber-500", cold: "bg-red-500" };
  const s = m.contacts;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-zinc-900">{s.title}</h1>
          <p className="mt-0.5 text-sm text-zinc-500">{s.help}</p>
        </div>
        <div className="flex gap-2">
          {can(user, "requestExport") ? (
            <LinkButton href={`/${locale}/exports?${new URLSearchParams(q ? { q } : {})}`} variant="secondary">
              {m.exports.exportThese}
            </LinkButton>
          ) : null}
          <LinkButton href={`${base}/new`}>+ {s.new}</LinkButton>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <div className="flex flex-wrap items-center gap-3 border-b border-zinc-100 p-3">
            <form action={base} className="min-w-56 flex-1">
              {tab !== "all" ? <input type="hidden" name="view" value={tab} /> : null}
              <input
                name="q"
                defaultValue={q ?? ""}
                placeholder={s.searchHint}
                aria-label={m.common.search}
                className="block h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none"
              />
            </form>
            <nav className="flex gap-0.5 rounded-lg bg-zinc-100 p-0.5 text-xs">
              {(["all", "mine", "companies"] as const).map((x) => (
                <Link
                  key={x}
                  href={href({ view: x === "all" ? undefined : x, q })}
                  aria-current={x === tab ? "page" : undefined}
                  className={cn("rounded-md px-3 py-1.5 font-medium", x === tab ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900")}
                >
                  {{ all: m.common.all, mine: s.mine, companies: s.companies }[x]}
                </Link>
              ))}
            </nav>
          </div>

          {rows.length === 0 ? (
            <div className="p-4">
              <Empty>{m.common.noResults}</Empty>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {rows.map((c) => {
                const name = locale === "ar" && c.fullNameAr ? c.fullNameAr : c.fullName;
                const active = c.id === preview?.contact.id;
                const tags = roles(c.kind, c.roles ?? []);
                const fresh = freshness(c.lastTouchAt);
                return (
                  <li key={c.id}>
                    {/* Phones open the full profile; wider screens show it in the panel beside the list. */}
                    <Link href={`${base}/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 lg:hidden">
                      <Initials name={c.fullName} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <bdi className="truncate text-sm font-medium text-zinc-900">{name}</bdi>
                          {c.nationality ? <span className="text-xs">{countryFlag(c.nationality)}</span> : null}
                        </div>
                        <div className="truncate text-xs text-zinc-500">
                          {c.primaryPhone ? <span dir="ltr">{c.primaryPhone}</span> : c.email}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 text-xs text-zinc-500">
                        <span className={cn("size-1.5 rounded-full", dot[fresh])} />
                        {c.lastTouchAt ? ago(c.lastTouchAt, m, locale) : s.never}
                      </div>
                    </Link>
                    <Link
                      href={href({ c: c.id, page: page > 1 ? String(page) : undefined })}
                      scroll={false}
                      className={cn(
                        "hidden items-center gap-3 px-4 py-3 hover:bg-zinc-50 lg:flex",
                        active && "bg-brand-50 shadow-[inset_3px_0_0_var(--color-brand-700)] rtl:shadow-[inset_-3px_0_0_var(--color-brand-700)]",
                      )}
                    >
                      <Initials name={c.fullName} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <bdi className="truncate text-sm font-medium text-zinc-900">{name}</bdi>
                          {c.nationality ? <span className="text-xs" title={countryName(c.nationality, locale)}>{countryFlag(c.nationality)}</span> : null}
                        </div>
                        <div className="truncate text-xs text-zinc-500">
                          {c.primaryPhone ? <span dir="ltr">{c.primaryPhone}</span> : null}
                          {c.primaryPhone && c.email ? " · " : ""}
                          {c.email}
                        </div>
                      </div>
                      <div className="flex w-44 flex-wrap gap-1">
                        {tags.map((t) => (
                          <Badge key={t} tone={ROLE_TONE[t]}>
                            {s.roles[t]}
                          </Badge>
                        ))}
                      </div>
                      <div className="flex w-32 shrink-0 items-center justify-end gap-1.5 text-xs text-zinc-500">
                        <span className={cn("size-1.5 shrink-0 rounded-full", dot[fresh])} />
                        <span className="truncate">{c.lastTouchAt ? ago(c.lastTouchAt, m, locale) : s.never}</span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t border-zinc-100 px-3">
            <Pager page={page} hasMore={hasMore} href={(p) => href({ page: String(p) })} labels={m.common} />
          </div>
        </section>

        <aside className="hidden overflow-hidden rounded-xl border border-zinc-200 bg-white lg:sticky lg:top-4 lg:block">
          {preview ? <Preview data={preview} m={m} locale={locale} user={user} /> : <p className="p-6 text-sm text-zinc-500">{s.pick}</p>}
        </aside>
      </div>
    </>
  );
}

function Preview({ data, m, locale, user }: { data: NonNullable<Awaited<ReturnType<typeof contactPreview>>>; m: Messages; locale: Locale; user: CurrentUser }) {
  const { contact: c, leads, deals, recent, canWrite } = data;
  const s = m.contacts;
  const name = locale === "ar" && c.fullNameAr ? c.fullNameAr : c.fullName;
  const tel = dialDigits(c.primaryPhone ?? "");
  const waLead = leads[0];
  const label = "text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase";
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-medium text-brand-700 hover:bg-zinc-100";
  const range = (min: string | number | null, max: string | number | null, show: (v: string | number) => string) =>
    min === null && max === null ? null : min !== null && max !== null && String(min) !== String(max) ? `${show(min)}–${show(max)}` : show((min ?? max)!);
  const lang = c.preferredLanguage === "ar" ? (locale === "ar" ? "العربية" : "Arabic") : c.preferredLanguage === "en" ? (locale === "ar" ? "الإنجليزية" : "English") : null;

  return (
    <>
      <header className="bg-brand-700 p-5 text-[#f4eff1]">
        <div className="flex items-center gap-3">
          <Initials name={c.fullName} dark big />
          <div className="min-w-0">
            <bdi className="block truncate font-display text-xl font-medium">{name}</bdi>
            <div className="truncate text-xs text-brand-300">
              {[c.nationality ? `${countryFlag(c.nationality)} ${countryName(c.nationality, locale)}` : null, lang, `${m.common.owner}: ${c.ownerName ?? m.common.unassigned}`]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {tel ? (
            <a href={`tel:+${tel}`} className={btn}>
              <Icon name="phone" className="size-3.5" /> {m.social.call}
            </a>
          ) : null}
          {waLead && canWrite ? (
            <Link href={`/${locale}/whatsapp?lead=${waLead.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700">
              <Icon name="whatsapp" className="size-3.5" /> {m.common.whatsapp}
            </Link>
          ) : null}
          {c.email ? (
            <a href={`mailto:${c.email}`} className={btn}>
              {m.common.email}
            </a>
          ) : null}
          <Link href={`/${locale}/contacts/${c.id}`} className={cn(btn, "ms-auto")}>
            {s.open} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span>
          </Link>
        </div>
      </header>

      <div className="space-y-5 p-5">
        <div>
          <div className={label}>{m.common.details}</div>
          <dl className="mt-2 space-y-1.5 text-sm">
            {[
              [m.common.phone, c.primaryPhone ? <span dir="ltr">{c.primaryPhone}</span> : "—"],
              [m.common.email, c.email ?? "—"],
              ...(canWrite ? [[s.isUaeResident, c.isUaeResident === null ? "—" : c.isUaeResident ? m.common.yes : m.common.no]] : []),
              [s.source, c.source ? m.enums.leadSource[c.source] : "—"],
              [s.added, formatDay(c.createdAt.toISOString(), locale)],
            ].map(([k, v], i) => (
              <div key={i} className="flex justify-between gap-3">
                <dt className="text-zinc-500">{k}</dt>
                <dd className="truncate text-end font-medium text-zinc-900">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <span className={label}>{s.leads}</span>
            {can(user, "manageLeads") && canWrite ? (
              <Link href={`/${locale}/leads/new?contactId=${c.id}`} className="text-xs font-medium text-brand-700 hover:underline">
                + {m.leads.new}
              </Link>
            ) : null}
          </div>
          {leads.length === 0 ? (
            <p className="mt-1.5 text-sm text-zinc-500">{s.noLeads}</p>
          ) : (
            <div className="mt-2 space-y-2">
              {leads.map((l) => {
                const beds = range(l.bedroomsMin, l.bedroomsMax, (v) => (Number(v) === 0 ? m.listings.studio : `${formatNumber(v, locale)} BR`));
                const budget = range(l.budgetMin, l.budgetMax, (v) => formatAedCompact(v, locale));
                const area = locale === "ar" && l.areaNameAr ? l.areaNameAr : l.areaName;
                return (
                  <Link key={l.id} href={`/${locale}/leads/${l.id}`} className="block rounded-lg border border-zinc-200 px-3 py-2.5 hover:border-zinc-300 hover:bg-zinc-50">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-zinc-900">
                        {[beds, area, budget].filter(Boolean).join(" · ") || m.enums.leadType[l.leadType]}
                      </span>
                      <Badge tone={leadTone(l.status)}>{m.enums.leadStatus[l.status]}</Badge>
                    </div>
                    {l.nextTask ? (
                      <div className="mt-0.5 truncate text-xs text-zinc-500">
                        <bdi>{s.nextTask.replace("{task}", m.enums.activityType[l.nextTask as keyof typeof m.enums.activityType] ?? l.nextTask)}</bdi>
                        {l.nextTaskAt ? ` · ${formatDay(new Date(l.nextTaskAt).toISOString(), locale)}` : ""}
                      </div>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className={label}>{s.deals}</div>
          {deals.length === 0 ? (
            <p className="mt-1.5 text-sm text-zinc-500">{s.noDeals}</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm">
              {deals.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/${locale}/deals/${d.id}`} className="font-medium text-zinc-900 hover:underline">
                    {d.reference}
                  </Link>
                  {d.agreedPrice !== null ? <span className="text-zinc-700">{formatAedCompact(d.agreedPrice, locale)}</span> : null}
                  <Badge tone={dealTone(d.stage)}>{m.enums.dealStage[d.stage]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <div className={label}>{s.recent}</div>
          {recent.length === 0 ? (
            <p className="mt-1.5 text-sm text-zinc-500">{s.noRecent}</p>
          ) : (
            <ul className="mt-1 divide-y divide-zinc-100">
              {recent.map((a) => (
                <li key={a.id} className="py-2 text-sm">
                  <span className="font-medium text-zinc-900">{m.enums.activityType[a.type]}</span>
                  <span className="text-zinc-400"> · {ago(a.createdAt, m, locale)} · {a.userName}</span>
                  {a.subject || a.body ? (
                    <bdi className="mt-0.5 line-clamp-2 block text-zinc-600">{a.subject ?? a.body}</bdi>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
