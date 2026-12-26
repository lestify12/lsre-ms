import Link from "next/link";
import { LiveSearchInput } from "@/components/live-search";
import { Icon } from "@/components/icons";
import { Pager } from "@/components/pager";
import { Badge, cn, Empty, LinkButton } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { ListingPurpose, ListingStatus } from "@/lib/db-types";
import { formatAedCompact, formatDay, formatNumber, todayInDubai } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listingPreview, listingStatusCounts, listListings } from "@/lib/services/listings";
import { listingTone } from "@/lib/tones";

const TABS = {
  active: ["active"],
  draft: ["draft"],
  offer: ["under_offer"],
  closed: ["sold", "withdrawn", "expired"],
  all: undefined,
} satisfies Record<string, ListingStatus[] | undefined>;
type Tab = keyof typeof TABS;

function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The one paperwork line a row shows: the worst problem, or "Paperwork OK". */
function paperwork(
  l: { status: ListingStatus; sellerAgreementExpiry: string | null; permitExpiry: string | null },
  today: string,
  m: Messages,
  locale: Locale,
): { tone: "red" | "amber" | "ok"; text: string } {
  if (!["active", "draft", "under_offer"].includes(l.status)) return { tone: "ok", text: "" };
  const soon = addDays(today, 30);
  const day = (d: string) => formatDay(d, locale);
  const s = m.listings;
  if (!l.sellerAgreementExpiry) return { tone: "red", text: s.warnNoFormA };
  if (l.sellerAgreementExpiry < today) return { tone: "red", text: s.warnFormAExpired };
  if (!l.permitExpiry) return { tone: "red", text: s.warnNoPermit };
  if (l.permitExpiry < today) return { tone: "red", text: s.warnPermitExpired };
  if (l.permitExpiry <= soon) return { tone: "amber", text: fmt(s.warnPermitSoon, { date: day(l.permitExpiry) }) };
  if (l.sellerAgreementExpiry <= soon) return { tone: "amber", text: fmt(s.warnFormASoon, { date: day(l.sellerAgreementExpiry) }) };
  return { tone: "ok", text: s.paperworkOk };
}

function Photo({ id, className }: { id: string | null; className: string }) {
  return id ? (
    // eslint-disable-next-line @next/next/no-img-element -- served from our own route, sizes vary
    <img src={`/api/media/${id}`} alt="" loading="lazy" className={cn("bg-zinc-100 object-cover", className)} />
  ) : (
    <div className={cn("grid place-items-center bg-[repeating-linear-gradient(135deg,var(--color-zinc-50)_0_8px,var(--color-zinc-100)_8px_9px)] text-zinc-300", className)}>
      <Icon name="building" className="size-6" />
    </div>
  );
}

export default async function ListingsPage({ searchParams }: PageProps<"/[locale]/listings">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const rawTab = searchParam(sp, "tab");
  // Old links used ?status=active etc.
  const legacy = searchParam(sp, "status");
  const tab: Tab = rawTab && rawTab in TABS ? (rawTab as Tab) : legacy === "draft" ? "draft" : legacy === "under_offer" ? "offer" : "active";
  const rawPurpose = searchParam(sp, "purpose");
  const purpose: ListingPurpose | undefined = rawPurpose === "sale" || rawPurpose === "rent" ? rawPurpose : undefined;
  const q = searchParam(sp, "q");
  const mine = searchParam(sp, "mine") === "1";
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const [{ rows, hasMore }, counts] = await Promise.all([
    listListings({ q, statuses: TABS[tab], purpose, mine: mine ? user.id : undefined, page }),
    listingStatusCounts(),
  ]);
  const selectedId = searchParam(sp, "l") ?? rows[0]?.id;
  const preview = selectedId ? await listingPreview(selectedId) : null;

  const base = `/${locale}/listings`;
  const href = (extra: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(
      Object.entries({ tab: tab === "active" ? undefined : tab, purpose, q, mine: mine ? "1" : undefined, ...extra }).filter(([, v]) => v) as [string, string][],
    )}`;
  const today = todayInDubai();
  const s = m.listings;
  const count = (t: Tab) => (TABS[t] ?? (Object.keys(m.enums.listingStatus) as ListingStatus[])).reduce((n, st) => n + (counts[st] ?? 0), 0);
  const price = (v: string | number, p: ListingPurpose) => `${formatAedCompact(v, locale)}${p === "rent" ? s.perYear : ""}`;
  const chip = (on: boolean) =>
    cn("rounded-full border px-3 py-1 text-xs font-medium", on ? "border-brand-700 bg-brand-700 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300");

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-zinc-900">{s.title}</h1>
          <p className="mt-0.5 text-sm text-zinc-500">{s.help}</p>
        </div>
        {can(user, "manageListings") ? <LinkButton href={`${base}/new`}>+ {s.new}</LinkButton> : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_27rem]">
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <div className="space-y-2.5 border-b border-zinc-100 p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <form action={base} className="min-w-56 flex-1">
                {tab !== "active" ? <input type="hidden" name="tab" value={tab} /> : null}
                {purpose ? <input type="hidden" name="purpose" value={purpose} /> : null}
                {mine ? <input type="hidden" name="mine" value="1" /> : null}
                <LiveSearchInput
                  defaultValue={q ?? ""}
                  reset={["l", "page"]}
                  placeholder={s.searchPlaceholder}
                  aria-label={m.common.search}
                  className="block h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none"
                />
              </form>
              <nav className="flex flex-wrap gap-0.5 rounded-lg bg-zinc-100 p-0.5 text-xs">
                {(["active", "draft", "offer", "closed", "all"] as const).map((t) => (
                  <Link
                    key={t}
                    href={href({ tab: t === "active" ? undefined : t })}
                    aria-current={t === tab ? "page" : undefined}
                    className={cn("rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap", t === tab ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900")}
                  >
                    {{ active: s.tabActive, draft: s.tabDraft, offer: s.tabOffer, closed: s.tabClosed, all: s.tabAll }[t]}{" "}
                    <span className="text-zinc-400">{formatNumber(count(t), locale)}</span>
                  </Link>
                ))}
              </nav>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Link href={href({ purpose: undefined })} className={chip(!purpose)}>
                {m.common.all}
              </Link>
              <Link href={href({ purpose: "sale" })} className={chip(purpose === "sale")}>
                {s.sale}
              </Link>
              <Link href={href({ purpose: "rent" })} className={chip(purpose === "rent")}>
                {s.rent}
              </Link>
              <Link href={href({ mine: mine ? undefined : "1" })} className={chip(mine)}>
                {s.myListings}
              </Link>
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="p-4">
              <Empty>{m.common.noResults}</Empty>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {rows.map((l) => {
                const title = (locale === "ar" ? l.titleAr : null) ?? l.titleEn ?? [l.buildingName, l.unitNumber].filter(Boolean).join(" ") ?? l.reference;
                const area = locale === "ar" && l.communityNameAr ? l.communityNameAr : l.communityName;
                const paper = paperwork(l, today, m, locale);
                const days = Math.max(0, Math.floor((new Date(`${today}T00:00:00Z`).getTime() - new Date(l.createdAt).getTime()) / 86_400_000));
                const active = l.id === preview?.listing.id;
                const row = (
                  <>
                    <Photo id={l.photoId} className="h-14 w-20 shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <bdi className="block truncate text-sm font-semibold text-zinc-900">{title}</bdi>
                      <div className="truncate text-xs text-zinc-500">
                        <span dir="ltr">{l.reference}</span> · {area}
                        {l.bedrooms !== null ? ` · ${l.bedrooms === 0 ? s.studio : fmt(s.bedsShort, { n: formatNumber(l.bedrooms, locale) })}` : ""}
                        {l.sizeSqft ? ` · ${fmt(s.sqft, { n: formatNumber(l.sizeSqft, locale) })}` : ""}
                      </div>
                      {paper.text ? (
                        <div className={cn("mt-0.5 truncate text-xs", paper.tone === "red" ? "font-medium text-red-600" : paper.tone === "amber" ? "text-amber-700" : "text-zinc-400")}>
                          {paper.tone === "red" ? "⚠ " : ""}
                          {paper.text}
                        </div>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-end">
                      <div className="text-sm font-semibold text-zinc-900 tabular-nums">{price(l.askingPrice, l.purpose)}</div>
                      <div className="text-xs text-zinc-500">{l.purpose === "rent" ? s.rent : s.sale}</div>
                    </div>
                    <div className="hidden w-28 shrink-0 text-end sm:block">
                      <Badge tone={listingTone(l.status)}>{m.enums.listingStatus[l.status]}</Badge>
                      <div className="mt-1 text-[11px] text-zinc-400">{fmt(s.daysListed, { n: formatNumber(days, locale) })}</div>
                    </div>
                  </>
                );
                return (
                  <li key={l.id}>
                    {/* Phones open the listing; wider screens show it in the panel beside the list. */}
                    <Link href={`${base}/${l.id}`} className="flex items-center gap-3 px-3.5 py-3 hover:bg-zinc-50 lg:hidden">
                      {row}
                    </Link>
                    <Link
                      href={href({ l: l.id, page: page > 1 ? String(page) : undefined })}
                      scroll={false}
                      className={cn(
                        "hidden items-center gap-3.5 px-4 py-3 hover:bg-zinc-50 lg:flex",
                        active && "bg-brand-50 shadow-[inset_3px_0_0_var(--color-brand-700)] rtl:shadow-[inset_-3px_0_0_var(--color-brand-700)]",
                      )}
                    >
                      {row}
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
          {preview ? <Preview data={preview} m={m} locale={locale} today={today} /> : <p className="p-6 text-sm text-zinc-500">{s.pick}</p>}
        </aside>
      </div>
    </>
  );
}

function Preview({ data, m, locale, today }: { data: NonNullable<Awaited<ReturnType<typeof listingPreview>>>; m: Messages; locale: Locale; today: string }) {
  const { listing: l, photoId, publications, viewings, deals, matching } = data;
  const s = m.listings;
  const title = (locale === "ar" ? l.titleAr : null) ?? l.titleEn ?? [l.buildingName, l.unitNumber].filter(Boolean).join(" ") ?? l.reference;
  const area = locale === "ar" && l.communityNameAr ? l.communityNameAr : l.communityName;
  const price = Number(l.askingPrice);
  const size = l.sizeSqft ? Number(l.sizeSqft) : null;
  const label = "text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase";
  const soon = addDays(today, 30);
  const expiry = (d: string | null) =>
    !d ? (
      <Badge tone="red">{m.common.missing}</Badge>
    ) : d < today ? (
      <Badge tone="red">{fmt(s.expiredOn, { date: formatDay(d, locale) })}</Badge>
    ) : d <= soon ? (
      <Badge tone="amber">{fmt(s.expiresOn, { date: formatDay(d, locale) })}</Badge>
    ) : (
      <Badge tone="green">{fmt(s.until, { date: formatDay(d, locale) })}</Badge>
    );
  const live = publications.filter((p) => p.status === "published" || p.status === "pending");

  return (
    <>
      <Photo id={photoId} className="aspect-[16/9] w-full" />
      <div className="space-y-5 p-5">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-zinc-500">
                <span dir="ltr">{l.reference}</span> · {m.enums.listingPurpose[l.purpose]}
              </div>
              <bdi className="mt-0.5 block font-display text-xl font-medium text-zinc-900">{title}</bdi>
              <div className="text-xs text-zinc-500">
                {[
                  area,
                  m.enums.propertyType[l.propertyType],
                  l.bedrooms !== null ? (l.bedrooms === 0 ? s.studio : fmt(s.bedsShort, { n: formatNumber(l.bedrooms, locale) })) : null,
                  size ? fmt(s.sqft, { n: formatNumber(size, locale) }) : null,
                  l.view,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
            <Badge tone={listingTone(l.status)}>{m.enums.listingStatus[l.status]}</Badge>
          </div>
          <div className="mt-3 flex items-end gap-6">
            <div>
              <div className="text-xs text-zinc-500">{s.asking}</div>
              <div className="font-display text-2xl font-medium text-zinc-900 tabular-nums">
                {formatAedCompact(price, locale)}
                {l.purpose === "rent" ? <span className="text-sm text-zinc-500">{s.perYear}</span> : null}
              </div>
            </div>
            {size && l.purpose === "sale" ? (
              <div>
                <div className="text-xs text-zinc-500">{s.perSqft}</div>
                <div className="font-display text-2xl font-medium text-zinc-900 tabular-nums">{formatNumber(Math.round(price / size), locale)}</div>
              </div>
            ) : null}
            <Link href={`/${locale}/listings/${l.id}`} className="ms-auto inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50">
              {s.open} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span>
            </Link>
          </div>
        </div>

        <div>
          <div className={label}>{s.paperwork}</div>
          <dl className="mt-2 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-zinc-700">{s.formA}</dt>
              <dd>{expiry(l.sellerAgreementExpiry)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-zinc-700">{s.permitNumber}</dt>
              <dd>{expiry(l.permitExpiry)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-zinc-700">{s.titleDeed}</dt>
              <dd>{l.titleDeedNumber ? <Badge tone="green">{s.uploaded}</Badge> : <Badge tone="gray">{m.common.missing}</Badge>}</dd>
            </div>
          </dl>
        </div>

        <div>
          <div className={label}>{s.publishedOn}</div>
          {live.length === 0 ? (
            <p className="mt-1.5 text-sm text-zinc-500">{s.notPublishedYet}</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {live.map((p) => (
                <Badge key={p.portal} tone={p.status === "published" ? "green" : "amber"}>
                  {p.status === "published" ? "✓ " : ""}
                  {m.enums.portal[p.portal]}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className={label}>{s.interest}</div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {[
              [viewings, s.viewings],
              [deals, s.dealsCount],
              [matching, s.matchingLeads],
            ].map(([n, k]) => (
              <div key={String(k)} className="rounded-lg border border-zinc-200 px-3 py-2">
                <div className="font-display text-xl font-medium text-zinc-900">{formatNumber(Number(n), locale)}</div>
                <div className="text-[11px] text-zinc-500">{k}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
