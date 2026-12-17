import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import type { ListingPurpose, PropertyType } from "@/lib/db-types";
import { siteCommunities, siteListings, type ListingFilter } from "@/lib/services/website";
import { CardGrid, field, GridSkeleton, HOME_TYPES, ListingCard, SamplesNote, TYPE_LABEL } from "./ui";

/** The search and results of the Buy (/properties) and Rent (/rent) pages. */

export type Search = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function readFilter(purpose: ListingPurpose, sp: Record<string, string | string[] | undefined>): ListingFilter {
  const type = one(sp.type);
  const beds = one(sp.beds);
  const max = Number(one(sp.max));
  return {
    purpose,
    q: one(sp.q).trim().slice(0, 80) || undefined,
    type: (HOME_TYPES as string[]).includes(type) ? (type as PropertyType) : undefined,
    beds: /^[0-4]$/.test(beds) ? Number(beds) : undefined,
    community: one(sp.area).slice(0, 80) || undefined,
    maxPrice: Number.isFinite(max) && max > 0 ? max : undefined,
  };
}

const PAGE = {
  sale: { path: "/properties", title: "Properties for sale in Dubai", prices: [1_000_000, 2_000_000, 3_000_000, 5_000_000, 10_000_000, 20_000_000], interest: "buy" },
  rent: { path: "/rent", title: "Properties for rent in Dubai", prices: [50_000, 75_000, 100_000, 150_000, 200_000, 300_000, 500_000], interest: "rent" },
} as const;

const money = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1000}K`);

export function ListingSearch({ purpose, searchParams }: { purpose: ListingPurpose; searchParams: Search }) {
  return (
    <div className="mx-auto max-w-7xl px-5 pt-10 pb-4 md:pt-14">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 md:text-[40px]">{PAGE[purpose].title}</h1>
      <Suspense fallback={<div className="mt-6 h-[60px] rounded-xl bg-zinc-100" aria-hidden />}>
        <Filters purpose={purpose} searchParams={searchParams} />
      </Suspense>
      <div className="mt-8">
        <Suspense fallback={<GridSkeleton count={6} />}>
          <Results purpose={purpose} searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

async function Filters({ purpose, searchParams }: { purpose: ListingPurpose; searchParams: Search }) {
  await connection();
  const f = readFilter(purpose, await searchParams);
  const areas = await siteCommunities(purpose);
  if (f.community && !areas.includes(f.community)) areas.push(f.community);
  const page = PAGE[purpose];
  return (
    <form action={page.path} className="mt-6 grid gap-2 rounded-xl bg-zinc-100 p-2 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr_auto]">
      <input name="q" type="search" defaultValue={f.q ?? ""} placeholder="Community or building" aria-label="Community or building" className={field} />
      <select name="area" aria-label="Area" defaultValue={f.community ?? ""} className={field}>
        <option value="">All areas</option>
        {areas.sort().map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
      <select name="type" aria-label="Property type" defaultValue={f.type ?? ""} className={field}>
        <option value="">Any type</option>
        {HOME_TYPES.map((t) => (
          <option key={t} value={t}>
            {TYPE_LABEL[t]}
          </option>
        ))}
      </select>
      <select name="beds" aria-label="Bedrooms" defaultValue={f.beds === undefined ? "" : String(f.beds)} className={field}>
        <option value="">Any beds</option>
        <option value="0">Studio</option>
        <option value="1">1 bed</option>
        <option value="2">2 beds</option>
        <option value="3">3 beds</option>
        <option value="4">4+ beds</option>
      </select>
      <select name="max" aria-label={purpose === "rent" ? "Maximum yearly rent" : "Maximum price"} defaultValue={f.maxPrice ? String(f.maxPrice) : ""} className={field}>
        <option value="">{purpose === "rent" ? "Any rent" : "Any price"}</option>
        {page.prices.map((p) => (
          <option key={p} value={p}>
            Up to AED {money(p)}
            {purpose === "rent" ? " / year" : ""}
          </option>
        ))}
      </select>
      <button type="submit" className="h-11 rounded-lg bg-zinc-950 px-6 text-sm font-medium text-white hover:bg-zinc-800">
        Search
      </button>
    </form>
  );
}

async function Results({ purpose, searchParams }: { purpose: ListingPurpose; searchParams: Search }) {
  await connection();
  const f = readFilter(purpose, await searchParams);
  const { listings, samples } = await siteListings(f);
  const filtered = Boolean(f.q || f.type || f.beds !== undefined || f.community || f.maxPrice);
  const page = PAGE[purpose];
  return (
    <>
      {samples ? <SamplesNote /> : null}
      <p className="mb-6 flex items-center gap-4 text-sm text-zinc-600">
        <span className="font-medium text-zinc-900 tabular-nums">{listings.length === 1 ? "1 property" : `${listings.length} properties`}</span>
        {filtered ? (
          <Link href={page.path} className="underline underline-offset-4 hover:text-zinc-950">
            Clear filters
          </Link>
        ) : null}
      </p>
      {listings.length ? (
        <CardGrid>
          {listings.map((l) => (
            <ListingCard key={l.reference} listing={l} />
          ))}
        </CardGrid>
      ) : (
        <div className="rounded-xl border border-zinc-200 px-6 py-14 text-center">
          <p className="text-lg font-semibold text-zinc-950">No properties match.</p>
          <Link href={`/contact?interest=${page.interest}`} className="mt-2 inline-block text-sm text-zinc-600 underline underline-offset-4 hover:text-zinc-950">
            Tell us what you need
          </Link>
        </div>
      )}
    </>
  );
}
