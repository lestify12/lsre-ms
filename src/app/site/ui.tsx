import Link from "next/link";
import type { PropertyType } from "@/lib/db-types";
import type { SiteListing, SiteProject } from "@/lib/services/website";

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

/** "2029-06-15" -> "Q2 2029". */
export function quarter(date: string | null): string | null {
  if (!date) return null;
  const [y, m] = date.split("-").map(Number);
  return y && m ? `Q${Math.ceil(m / 3)} ${y}` : null;
}

/** AED 3,450,000 */
export const price = (aed: number) => `AED ${Math.round(aed).toLocaleString("en-US")}`;

/** AED 3.45M / AED 775K, for cards. */
export function shortPrice(aed: number) {
  if (aed >= 1_000_000) return `AED ${(aed / 1_000_000).toFixed(aed >= 10_000_000 ? 1 : 2).replace(/\.?0+$/, "")}M`;
  return `AED ${Math.round(aed / 1000)}K`;
}

/** "AED 3,450,000", or for rent "AED 120,000 / year". */
export const listingPrice = (l: Pick<SiteListing, "price" | "purpose">) => `${price(l.price)}${l.purpose === "rent" ? " / year" : ""}`;

export const beds = (n: number | null) => (n === null ? null : n === 0 ? "Studio" : `${n} bed`);

/** The Luxe Signature Real Estate logo: wide (LS mark beside the name) for the header, stacked for the footer. */
export function Wordmark({ light = false, stacked = false }: { light?: boolean; stacked?: boolean }) {
  if (stacked)
    // eslint-disable-next-line @next/next/no-img-element -- small static logo, no resizing needed
    return <img src="/site/logo-stacked-light.png" alt="Luxe Signature Real Estate" width={900} height={590} className="h-24 w-auto" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static logo, no resizing needed
    <img src={light ? "/site/logo-wide-light.png" : "/site/logo-wide-navy.png"} alt="Luxe Signature Real Estate" width={1000} height={169} className="h-7 w-auto md:h-8" />
  );
}

export function Kicker({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
  return <p className={cn("text-[11px] font-medium tracking-[0.16em] uppercase", light ? "text-zinc-400" : "text-zinc-500")}>{children}</p>;
}

/** A section heading with an optional "all" link on the right. */
export function SectionHead({ kicker, title, href, linkLabel, light = false }: { kicker?: string; title: string; href?: string; linkLabel?: string; light?: boolean }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        {kicker ? <Kicker light={light}>{kicker}</Kicker> : null}
        <h2 className={cn("mt-2 text-3xl font-semibold tracking-tight md:text-[40px] md:leading-[1.1]", light ? "text-white" : "text-zinc-950")}>{title}</h2>
      </div>
      {href ? (
        <Link
          href={href}
          className={cn(
            "rounded-full border px-4 py-2 text-[13px] font-medium",
            light ? "border-zinc-700 text-white hover:bg-zinc-800" : "border-zinc-300 text-zinc-900 hover:bg-zinc-100",
          )}
        >
          {linkLabel ?? "View all"} →
        </Link>
      ) : null}
    </div>
  );
}

/** A grey frame where a photo goes, until the listing or project has one. */
export function NoPhoto({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={cn("grid h-full w-full place-items-center bg-zinc-200 text-zinc-500", className)}>
      <span className="flex flex-col items-center gap-1.5 text-xs">
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m4 17 5-5 4 4 3-3 4 4" />
        </svg>
        {label}
      </span>
    </div>
  );
}

export function ListingPicture({ listing, className, eager = false }: { listing: SiteListing; className?: string; eager?: boolean }) {
  const first = listing.photos[0];
  if (!first) return <NoPhoto label={listing.sample ? "Sample listing" : "Photos coming soon"} className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- served from our own route, sizes vary
    <img src={first} alt={listing.title} loading={eager ? "eager" : "lazy"} className={cn("h-full w-full object-cover", className)} />
  );
}

export function Badge({ children, tone = "light" }: { children: React.ReactNode; tone?: "light" | "dark" }) {
  return (
    <span className={cn("rounded-md px-2 py-1 text-[11px] font-semibold", tone === "dark" ? "bg-zinc-950 text-white" : "bg-white text-zinc-900 shadow-sm")}>
      {children}
    </span>
  );
}

export function ListingCard({ listing }: { listing: SiteListing }) {
  const facts = [beds(listing.bedrooms), listing.bathrooms !== null ? `${listing.bathrooms} bath` : null, listing.sizeSqft ? `${listing.sizeSqft.toLocaleString("en-US")} sq ft` : null].filter(Boolean);
  return (
    <Link href={`/properties/${encodeURIComponent(listing.reference)}`} className="group block">
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl">
        <ListingPicture listing={listing} className="transition-transform duration-500 group-hover:scale-[1.03]" />
        <span className="absolute start-3 top-3 flex gap-1.5">
          <Badge>{TYPE_LABEL[listing.propertyType]}</Badge>
          {listing.sample ? <Badge tone="dark">Sample</Badge> : null}
        </span>
      </div>
      <p className="mt-3 text-xl font-semibold tracking-tight text-zinc-950 tabular-nums">
        {price(listing.price)}
        {listing.purpose === "rent" ? <span className="text-[15px] font-normal text-zinc-500"> / year</span> : null}
      </p>
      <p className="mt-0.5 truncate text-[15px] text-zinc-800 group-hover:underline">{listing.title}</p>
      <p className="mt-1 text-[13px] text-zinc-500">
        {facts.join(" · ")} · {listing.community}
      </p>
    </Link>
  );
}

/** Stock photos of Dubai shown on projects until the CRM holds their own images. */
const PROJECT_PHOTOS = ["museum-of-the-future", "dubai-skyline", "burj-khalifa", "sheikh-zayed-road", "burj-khalifa-palms"];

export function projectPhoto(id: string) {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return `/site/photos/${PROJECT_PHOTOS[n % PROJECT_PHOTOS.length]}.webp`;
}

export function ProjectPicture({ project, eager = false }: { project: SiteProject; eager?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static stock photo
    <img src={projectPhoto(project.id)} alt={project.community ?? "Dubai"} loading={eager ? "eager" : "lazy"} className="h-full w-full object-cover" />
  );
}

export function ProjectCard({ project }: { project: SiteProject }) {
  return (
    <Link href={`/projects/${project.id}`} className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <div className="relative aspect-[16/10] overflow-hidden">
        <ProjectPicture project={project} />
        {project.plan ? (
          <span className="absolute start-3 top-3">
            <Badge tone="dark">{project.plan} plan</Badge>
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="text-[17px] font-semibold tracking-tight text-zinc-950 group-hover:underline">{project.name}</p>
        <p className="mt-1 text-[13px] text-zinc-500">
          {project.community ?? "Dubai"} · {project.developer}
        </p>
        <p className="mt-3 border-t border-zinc-100 pt-3 text-[13px] text-zinc-700">
          {project.handover ? `Handover ${quarter(project.handover)}` : project.status === "pre_launch" ? "Launching soon" : "Handover to be announced"}
        </p>
        <p className="mt-4 rounded-lg bg-zinc-950 py-2.5 text-center text-sm font-medium text-white">
          {project.fromPrice ? `from ${shortPrice(project.fromPrice)}` : "Price on request"}
        </p>
      </div>
    </Link>
  );
}

/**
 * Cards in a grid. With `swipe`, phones get one row that scrolls sideways instead (the next card peeks in at the
 * edge), so a home page section takes one screen rather than one screen per card.
 */
export function CardGrid({ children, cols = 3, swipe = false }: { children: React.ReactNode; cols?: 3 | 4; swipe?: boolean }) {
  return (
    <div
      className={cn(
        "grid gap-x-5 gap-y-10 sm:grid-cols-2",
        cols === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3",
        swipe &&
          "max-sm:-mx-5 max-sm:flex max-sm:snap-x max-sm:snap-mandatory max-sm:gap-3 max-sm:overflow-x-auto max-sm:scroll-px-5 max-sm:px-5 max-sm:pb-1 max-sm:[scrollbar-width:none] max-sm:*:w-[80%] max-sm:*:shrink-0 max-sm:*:snap-start max-sm:[&::-webkit-scrollbar]:hidden",
      )}
    >
      {children}
    </div>
  );
}

export function GridSkeleton({ count = 3, cols = 3, swipe = false }: { count?: number; cols?: 3 | 4; swipe?: boolean }) {
  return (
    <CardGrid cols={cols} swipe={swipe}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden>
          <div className="aspect-[4/3] animate-pulse rounded-xl bg-zinc-200" />
          <div className="mt-3 h-5 w-1/3 rounded bg-zinc-200" />
          <div className="mt-2 h-4 w-2/3 rounded bg-zinc-200" />
        </div>
      ))}
    </CardGrid>
  );
}

export function SamplesNote() {
  return (
    <p className="mb-8 rounded-lg bg-zinc-100 px-4 py-3 text-sm text-zinc-600">
      Sample homes shown. Real listings appear once an agent turns on the Website portal for a listing in the CRM.
    </p>
  );
}

export const field = "h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 text-[16px] text-zinc-900 outline-none focus:border-zinc-900 sm:text-sm";
