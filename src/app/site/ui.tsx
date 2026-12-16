import Link from "next/link";
import type { PropertyType } from "@/lib/db-types";
import type { SiteListing } from "@/lib/services/website";

/** Website pieces shared by its pages (server-safe: no state). */

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export const TYPE_LABEL: Record<PropertyType, string> = {
  apartment: "Apartment",
  duplex: "Duplex",
  office: "Office",
  other: "Property",
  penthouse: "Penthouse",
  plot: "Plot",
  retail: "Retail",
  townhouse: "Townhouse",
  villa: "Villa",
  warehouse: "Warehouse",
};

/** Homes people search for on the website (the business types are left out). */
export const HOME_TYPES: PropertyType[] = ["apartment", "villa", "townhouse", "penthouse", "duplex", "plot"];

export const price = (aed: number) => `AED ${Math.round(aed).toLocaleString("en-US")}`;

export function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <span className="block leading-none">
      <span className={cn("block font-display text-[22px] font-medium tracking-[0.18em]", light ? "text-white" : "text-[#1c1a17]")}>LUXE SIGNATURE</span>
      <span className={cn("mt-1 block text-[9px] tracking-[0.42em]", light ? "text-[#d9c7a3]" : "text-[#9a7b4f]")}>REAL ESTATE · DUBAI</span>
    </span>
  );
}

export function Eyebrow({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
  return <p className={cn("text-[11px] font-medium tracking-[0.28em] uppercase", light ? "text-[#d9c7a3]" : "text-[#9a7b4f]")}>{children}</p>;
}

export function SectionTitle({ eyebrow, title, intro, light = false }: { eyebrow: string; title: string; intro?: string; light?: boolean }) {
  return (
    <div className="max-w-2xl">
      <Eyebrow light={light}>{eyebrow}</Eyebrow>
      <h2 className={cn("mt-3 font-display text-4xl leading-[1.1] font-medium md:text-5xl", light ? "text-white" : "text-[#1c1a17]")}>{title}</h2>
      {intro ? <p className={cn("mt-4 text-[15px] leading-7", light ? "text-[#cfc6b6]" : "text-[#5e574c]")}>{intro}</p> : null}
    </div>
  );
}

/** A line drawing of the Dubai skyline, for the top of the home page and empty photo frames. */
export function Skyline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1200 220" preserveAspectRatio="xMidYMax slice" className={className} fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <path d="M0 219h1200" />
      {/* towers, left to right */}
      <path d="M40 219V150h34v69M52 150v-14h10v14" />
      <path d="M96 219V120h28v99M110 120V104" />
      <path d="M146 219V160h46v59" />
      <path d="M210 219V96c10-18 24-18 34 0v123" />
      <path d="M262 219V136h30v83M270 136l7-12 7 12" />
      <path d="M318 219V70h22v149M329 70V48" />
      <path d="M360 219V128h40v91" />
      {/* the tallest tower: stepped, tapering to a needle */}
      <path d="M440 219V150h14v-40h10V70h8V36h4V6M480 219V150h-14v-40h-10V70h-8V36h-4" />
      <path d="M500 219V140h36v79M518 140v-18" />
      <path d="M556 219V112c0-8 30-8 30 0v107" />
      <path d="M606 219V158h52v61" />
      {/* the sail-shaped hotel on its island */}
      <path d="M690 219c4-70 30-130 74-168v168M690 219h96M764 51l8-10" />
      <path d="M812 219V132h26v87M825 132v-22" />
      <path d="M858 219V90h32v129M866 90l8-16 8 16" />
      <path d="M912 219V150h40v69" />
      {/* the frame */}
      <path d="M972 219V104h56v115M984 219V116h32v103" />
      <path d="M1050 219V126h30v93M1065 126v-20" />
      <path d="M1100 219V160h44v59" />
      <path d="M1160 219V138h26v81" />
    </svg>
  );
}

/** The picture at the top of a card or listing page: the first photo, or a drawn frame when there is none. */
export function ListingPicture({ listing, className, eager = false }: { listing: SiteListing; className?: string; eager?: boolean }) {
  const first = listing.photoIds[0];
  if (first) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- served from our own route, sizes vary
      <img src={`/api/media/${first}`} alt={listing.title} loading={eager ? "eager" : "lazy"} className={cn("h-full w-full object-cover", className)} />
    );
  }
  return (
    <div className={cn("relative h-full w-full overflow-hidden bg-gradient-to-b from-[#2a2620] to-[#4a4134]", className)}>
      <Skyline className="absolute inset-x-0 bottom-0 h-3/5 w-full text-[#d9c7a3]/45" />
      <span className="absolute start-4 top-4 font-display text-lg text-[#efe6d6]/90">{listing.community}</span>
    </div>
  );
}

export function SampleBadge() {
  return <span className="rounded-full bg-[#faf8f4]/90 px-2.5 py-1 text-[10px] font-semibold tracking-[0.16em] text-[#7a5f37] uppercase">Sample</span>;
}

export function ListingCard({ listing }: { listing: SiteListing }) {
  const facts = [
    listing.bedrooms !== null ? (listing.bedrooms === 0 ? "Studio" : `${listing.bedrooms} bed`) : null,
    listing.bathrooms !== null ? `${listing.bathrooms} bath` : null,
    listing.sizeSqft ? `${listing.sizeSqft.toLocaleString("en-US")} sq ft` : null,
  ].filter(Boolean);
  return (
    <Link href={`/properties/${encodeURIComponent(listing.reference)}`} className="group block">
      <div className="relative aspect-[4/3] overflow-hidden rounded-sm">
        <div className="h-full w-full transition-transform duration-700 group-hover:scale-[1.03]">
          <ListingPicture listing={listing} />
        </div>
        {listing.sample ? (
          <span className="absolute end-3 top-3">
            <SampleBadge />
          </span>
        ) : null}
      </div>
      <div className="mt-4">
        <p className="text-[11px] tracking-[0.2em] text-[#9a7b4f] uppercase">
          {TYPE_LABEL[listing.propertyType]} · {listing.community}
        </p>
        <h3 className="mt-1.5 font-display text-2xl leading-tight text-[#1c1a17] group-hover:underline group-hover:decoration-[#c9b38a] group-hover:underline-offset-4">
          {listing.title}
        </h3>
        <p className="mt-2 text-sm text-[#6b6458]">{facts.join("  ·  ")}</p>
        <p className="mt-2 text-[15px] font-medium text-[#1c1a17] tabular-nums">{price(listing.price)}</p>
      </div>
    </Link>
  );
}

export function ListingGrid({ listings }: { listings: SiteListing[] }) {
  return (
    <div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
      {listings.map((l) => (
        <ListingCard key={l.reference} listing={l} />
      ))}
    </div>
  );
}

export function ListingGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <div className="aspect-[4/3] animate-pulse rounded-sm bg-[#ece6db]" />
          <div className="mt-4 h-3 w-1/3 rounded bg-[#ece6db]" />
          <div className="mt-3 h-6 w-4/5 rounded bg-[#ece6db]" />
          <div className="mt-3 h-3 w-1/2 rounded bg-[#ece6db]" />
        </div>
      ))}
    </div>
  );
}

export function SamplesNote() {
  return (
    <p className="mb-8 rounded-sm border border-dashed border-[#d6c7a8] bg-[#f6f1e7] px-4 py-3 text-sm text-[#6b5a3e]">
      These are sample homes to show the design. Real listings appear here once an agent marks a listing for the “Website” portal in the CRM.
    </p>
  );
}

/** Dubai areas we work in: the home page's area tiles. */
export const AREAS = [
  { name: "Dubai Marina", note: "Waterfront towers, the marina walk and the beach." },
  { name: "Downtown Dubai", note: "Burj Khalifa, the Dubai Mall and the opera district." },
  { name: "Palm Jumeirah", note: "Beachfront villas and apartments on the island." },
  { name: "Dubai Hills Estate", note: "Family villas around the park and the golf course." },
  { name: "Business Bay", note: "Canal-side living next to Downtown." },
  { name: "Jumeirah", note: "Low-rise villas and townhouses close to the sea." },
];
