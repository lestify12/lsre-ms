import Link from "next/link";
import { Icon } from "@/components/icons";
import { LiveSearchInput } from "@/components/live-search";
import { Badge, cn, Empty, LinkButton } from "@/components/ui";
import { fmt, type Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAedCompact, formatDay, formatNumber, formatPct } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { coverPosition, listProjects, projectPreview, unitStock } from "@/lib/services/projects";

type Stock = ReturnType<typeof unitStock>;

/** Available (green) / reserved (amber) / sold (grey) as one bar. */
function StockBar({ stock, className }: { stock: Stock; className?: string }) {
  if (stock.total === 0) return <div className={cn("h-1.5 rounded-full bg-zinc-100", className)} />;
  return (
    <div className={cn("flex h-1.5 gap-0.5 overflow-hidden rounded-full", className)} aria-hidden>
      {stock.available ? <div className="bg-emerald-500" style={{ flex: stock.available }} /> : null}
      {stock.reserved ? <div className="bg-amber-400" style={{ flex: stock.reserved }} /> : null}
      {stock.sold ? <div className="bg-zinc-300" style={{ flex: stock.sold }} /> : null}
    </div>
  );
}

function Cover({ id, has, className, position }: { id: string; has: boolean; className: string; position: string }) {
  return has ? (
    // eslint-disable-next-line @next/next/no-img-element -- served from our own route
    <img src={`/api/projects/${id}/cover`} alt="" loading="lazy" className={cn("bg-zinc-100 object-cover", className)} style={{ objectPosition: position }} />
  ) : (
    <div className={cn("grid place-items-center bg-[repeating-linear-gradient(135deg,var(--color-zinc-50)_0_8px,var(--color-zinc-100)_8px_9px)] text-zinc-300", className)}>
      <Icon name="building" className="size-6" />
    </div>
  );
}

function handover(date: string | null, locale: Locale) {
  if (!date) return null;
  const d = new Date(`${date}T00:00:00Z`);
  return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear().toLocaleString(locale === "ar" ? "ar-AE" : "en-GB", { useGrouping: false })}`;
}

export default async function ProjectsPage({ searchParams }: PageProps<"/[locale]/projects">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const q = searchParam(sp, "q")?.slice(0, 100);
  const inStock = searchParam(sp, "stock") === "1";
  const projects = await listProjects({ q, inStock });
  const selectedId = searchParam(sp, "p");
  const selected = projects.find((p) => p.id === selectedId) ?? projects[0];
  const preview = selected ? await projectPreview(selected.id) : null;
  const base = `/${locale}/projects`;
  const t = m.projects;
  const href = (extra: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ q, stock: inStock ? "1" : undefined, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const chip = (on: boolean) =>
    cn("rounded-full border px-3 py-1 text-xs font-medium", on ? "border-brand-700 bg-brand-700 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300");

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-zinc-900">{t.title}</h1>
          <p className="mt-0.5 text-sm text-zinc-500">{t.help}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(user, "manageSettings") ? (
            <LinkButton href={`${base}/import-dld`} variant="secondary">
              {t.dldImport}
            </LinkButton>
          ) : null}
          {can(user, "manageProjects") ? (
            <LinkButton href={`${base}/photos`} variant="secondary">
              {t.bulkPhotos}
            </LinkButton>
          ) : null}
          {can(user, "manageProjects") ? <LinkButton href={`${base}/new`}>+ {t.new}</LinkButton> : null}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_28rem]">
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <div className="flex flex-wrap items-center gap-2.5 border-b border-zinc-100 p-3">
            <form action={base} className="min-w-56 flex-1">
              {inStock ? <input type="hidden" name="stock" value="1" /> : null}
              <LiveSearchInput
                defaultValue={q ?? ""}
                reset={["p"]}
                placeholder={t.searchHint}
                aria-label={m.common.search}
                className="block h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none"
              />
            </form>
            <div className="flex gap-1.5">
              <Link href={href({ stock: undefined })} className={chip(!inStock)}>
                {t.allProjects}
              </Link>
              <Link href={href({ stock: "1" })} className={chip(inStock)}>
                {t.inStock}
              </Link>
            </div>
          </div>
          {projects.length === 0 ? (
            <div className="p-4">
              <Empty>{m.common.noResults}</Empty>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {projects.map((p) => {
                const name = locale === "ar" && p.nameAr ? p.nameAr : p.name;
                const area = locale === "ar" && p.communityNameAr ? p.communityNameAr : p.communityName;
                const stock = { available: Number(p.availableCount), reserved: Number(p.reservedCount), sold: Number(p.soldCount), total: 0 };
                stock.total = stock.available + stock.reserved + stock.sold;
                const from = p.fromPrice ?? (Number(p.unitCount) === 0 ? p.startingPrice : null);
                const ho = handover(p.expectedHandover, locale);
                const row = (
                  <>
                    <Cover id={p.id} has={p.hasCover} position={coverPosition(p)} className="h-14 w-20 shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <bdi className="block truncate text-sm font-semibold text-zinc-900">{name}</bdi>
                      <div className="truncate text-xs text-zinc-500">
                        {[p.developerName, area, ho ? `${t.handover} ${ho}` : null].filter(Boolean).join(" · ")}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <StockBar stock={stock} className="w-14 shrink-0 sm:w-36" />
                        <span className="truncate text-xs text-zinc-500">
                          {stock.total ? fmt(t.availableOf, { n: formatNumber(stock.available, locale), total: formatNumber(stock.total, locale) }) : t.noUnits}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-end">
                      {from ? (
                        <>
                          <div className="text-[11px] text-zinc-500">{t.from}</div>
                          <div className="text-sm font-semibold text-zinc-900 tabular-nums">{formatAedCompact(from, locale)}</div>
                        </>
                      ) : (
                        <Badge>{m.enums.projectStatus[p.status]}</Badge>
                      )}
                    </div>
                  </>
                );
                return (
                  <li key={p.id}>
                    <Link href={`${base}/${p.id}`} className="flex items-center gap-3 px-3.5 py-3 hover:bg-zinc-50 lg:hidden">
                      {row}
                    </Link>
                    <Link
                      href={href({ p: p.id })}
                      scroll={false}
                      className={cn(
                        "hidden items-center gap-3.5 px-4 py-3 hover:bg-zinc-50 lg:flex",
                        p.id === selected?.id && "bg-brand-50 shadow-[inset_3px_0_0_var(--color-brand-700)] rtl:shadow-[inset_-3px_0_0_var(--color-brand-700)]",
                      )}
                    >
                      {row}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="hidden overflow-hidden rounded-xl border border-zinc-200 bg-white lg:sticky lg:top-4 lg:block">
          {preview ? <Preview data={preview} m={m} locale={locale} /> : <p className="p-6 text-sm text-zinc-500">{t.pick}</p>}
        </aside>
      </div>
    </>
  );
}

function Preview({ data, m, locale }: { data: NonNullable<Awaited<ReturnType<typeof projectPreview>>>; m: Messages; locale: Locale }) {
  const { project: p, types, plans, stock } = data;
  const t = m.projects;
  const name = locale === "ar" && p.nameAr ? p.nameAr : p.name;
  const area = locale === "ar" && p.communityNameAr ? p.communityNameAr : p.communityName;
  const from = types.length ? Math.min(...types.map((x) => Number(x.fromPrice))) : stock.total === 0 && p.startingPrice ? Number(p.startingPrice) : null;
  const pct = p.constructionPct ? Number(p.constructionPct) : null;
  const label = "text-[11px] font-medium tracking-[0.14em] text-zinc-500 uppercase";
  const typeName = (x: (typeof types)[number]) =>
    x.propertyType === "apartment" && x.bedrooms !== null
      ? x.bedrooms === 0
        ? m.listings.studio
        : fmt(m.listings.bedsShort, { n: formatNumber(x.bedrooms, locale) })
      : `${m.enums.propertyType[x.propertyType]}${x.bedrooms ? ` · ${fmt(m.listings.bedsShort, { n: formatNumber(x.bedrooms, locale) })}` : ""}`;
  return (
    <>
      <Cover id={p.id} has={Boolean(p.coverKey)} position={coverPosition(p)} className="aspect-[16/9] w-full" />
      <div className="space-y-5 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-zinc-500">{[p.developerName, area].filter(Boolean).join(" · ")}</div>
            <bdi className="mt-0.5 block font-display text-xl font-medium text-zinc-900">{name}</bdi>
          </div>
          <Badge>{m.enums.projectStatus[p.status]}</Badge>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[
            [t.from, from !== null ? formatAedCompact(from, locale) : "—"],
            [t.handover, handover(p.expectedHandover, locale) ?? "—"],
            [t.plan, plans[0]?.name ?? t.noPlan],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0 rounded-lg border border-zinc-200 px-3 py-2">
              <div className="text-[11px] text-zinc-500">{k}</div>
              <div className="truncate text-sm font-semibold text-zinc-900" title={v}>
                {v}
              </div>
            </div>
          ))}
        </div>

        {pct !== null ? (
          <div>
            <div className={label}>{t.construction}</div>
            <div className="mt-2 flex items-center gap-3">
              <div className="h-1.5 flex-1 rounded-full bg-zinc-100">
                <div className="h-1.5 rounded-full bg-brand-700" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
              </div>
              <span className="text-sm font-semibold text-zinc-900 tabular-nums">{formatPct(pct, locale)}</span>
            </div>
            {p.expectedHandover ? <div className="mt-1 text-xs text-zinc-500">{formatDay(p.expectedHandover, locale)}</div> : null}
          </div>
        ) : null}

        <div>
          <div className={label}>{t.unitsLabel}</div>
          {stock.total === 0 ? (
            <p className="mt-1.5 text-sm text-zinc-500">{t.noUnits}</p>
          ) : (
            <>
              <StockBar stock={stock} className="mt-2 h-2" />
              <div className="mt-1.5 flex flex-wrap gap-x-4 text-xs">
                <span className="text-emerald-700">
                  ● {m.enums.inventoryStatus.available} {formatNumber(stock.available, locale)}
                </span>
                <span className="text-amber-700">
                  ● {t.reserved} {formatNumber(stock.reserved, locale)}
                </span>
                <span className="text-zinc-500">
                  ● {t.sold} {formatNumber(stock.sold, locale)}
                </span>
              </div>
              {types.length ? (
                <table className="mt-3 w-full text-sm">
                  <thead>
                    <tr className="border-b border-zinc-100 text-[11px] tracking-wide text-zinc-500 uppercase">
                      <th className="py-1.5 text-start font-medium">{t.type}</th>
                      <th className="py-1.5 text-end font-medium">{m.enums.inventoryStatus.available}</th>
                      <th className="py-1.5 text-end font-medium">{t.from}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {types.map((x) => (
                      <tr key={`${x.propertyType}-${x.bedrooms}`}>
                        <td className="py-1.5 text-zinc-800">{typeName(x)}</td>
                        <td className="py-1.5 text-end tabular-nums">{formatNumber(x.n, locale)}</td>
                        <td className="py-1.5 text-end font-semibold tabular-nums">{formatAedCompact(x.fromPrice, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="mt-2 text-sm text-zinc-500">{t.noneAvailable}</p>
              )}
            </>
          )}
        </div>

        <Link
          href={`/${locale}/projects/${p.id}?status=available`}
          className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800"
        >
          {t.seeUnits} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span>
        </Link>
      </div>
    </>
  );
}
