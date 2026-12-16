import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import type { PropertyType } from "@/lib/db-types";
import { siteCommunities, siteListings, type ListingFilter } from "@/lib/services/website";
import { HOME_TYPES, ListingGrid, ListingGridSkeleton, SamplesNote, SectionTitle, TYPE_LABEL } from "../ui";

export const metadata: Metadata = { title: "Properties for sale" };

type Search = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function readFilter(sp: Record<string, string | string[] | undefined>): ListingFilter {
  const type = one(sp.type);
  const beds = one(sp.beds);
  const max = Number(one(sp.max));
  return {
    type: (HOME_TYPES as string[]).includes(type) ? (type as PropertyType) : undefined,
    beds: /^[0-4]$/.test(beds) ? Number(beds) : undefined,
    community: one(sp.area).slice(0, 80) || undefined,
    maxPrice: Number.isFinite(max) && max > 0 ? max : undefined,
  };
}

const PRICES = [1_000_000, 2_000_000, 3_000_000, 5_000_000, 10_000_000, 20_000_000];

export default function PropertiesPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="mx-auto max-w-6xl px-5 pt-16">
      <SectionTitle eyebrow="Properties" title="Homes for sale in Dubai" />
      <Suspense fallback={<FiltersShell />}>
        <Filters searchParams={searchParams} />
      </Suspense>
      <div className="mt-12">
        <Suspense fallback={<ListingGridSkeleton count={6} />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

const field = "h-11 w-full rounded-sm border border-[#d9d1c3] bg-white px-3 text-sm text-[#1c1a17] outline-none focus:border-[#9a7b4f]";

function FiltersShell() {
  return <div className="mt-10 h-[60px] rounded-sm border border-[#e7e1d6] bg-[#f3efe7]" aria-hidden />;
}

async function Filters({ searchParams }: { searchParams: Search }) {
  await connection();
  const sp = await searchParams;
  const f = readFilter(sp);
  const areas = await siteCommunities();
  if (f.community && !areas.includes(f.community)) areas.push(f.community);
  return (
    <form action="/properties" className="mt-10 grid gap-2 rounded-sm border border-[#e7e1d6] bg-[#f3efe7] p-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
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
        <option value="">Any bedrooms</option>
        <option value="0">Studio</option>
        <option value="1">1 bedroom</option>
        <option value="2">2 bedrooms</option>
        <option value="3">3 bedrooms</option>
        <option value="4">4+ bedrooms</option>
      </select>
      <select name="max" aria-label="Maximum price" defaultValue={f.maxPrice ? String(f.maxPrice) : ""} className={field}>
        <option value="">Any price</option>
        {PRICES.map((p) => (
          <option key={p} value={p}>
            Up to AED {p >= 1_000_000 ? `${p / 1_000_000}M` : p.toLocaleString("en-US")}
          </option>
        ))}
      </select>
      <button type="submit" className="h-11 rounded-sm bg-[#1c1a17] px-6 text-sm font-medium text-[#faf8f4] hover:bg-[#3a352d]">
        Search
      </button>
    </form>
  );
}

async function Results({ searchParams }: { searchParams: Search }) {
  await connection();
  const f = readFilter(await searchParams);
  const { listings, samples } = await siteListings(f);
  const filtered = Boolean(f.type || f.beds !== undefined || f.community || f.maxPrice);
  return (
    <>
      {samples ? <SamplesNote /> : null}
      <p className="mb-8 text-sm text-[#6b6458]">
        {listings.length === 1 ? "1 home" : `${listings.length} homes`}
        {filtered ? (
          <>
            {" "}
            match your search.{" "}
            <Link href="/properties" className="text-[#9a7b4f] underline underline-offset-4 hover:text-[#1c1a17]">
              Clear search
            </Link>
          </>
        ) : null}
      </p>
      {listings.length ? (
        <ListingGrid listings={listings} />
      ) : (
        <div className="rounded-sm border border-[#e7e1d6] px-6 py-14 text-center">
          <p className="font-display text-2xl">Nothing matches yet</p>
          <p className="mt-2 text-sm text-[#6b6458]">
            <Link href="/contact?interest=buy" className="text-[#9a7b4f] underline underline-offset-4">
              Tell us what you’re looking for
            </Link>{" "}
            and we’ll let you know.
          </p>
        </div>
      )}
    </>
  );
}
