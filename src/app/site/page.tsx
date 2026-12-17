import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteAreaCounts, siteListings, siteProjects } from "@/lib/services/website";
import { OFFICE } from "./contact-info";
import { EnquiryForm } from "./enquiry-form";
import { HeroSearch } from "./hero-search";
import { CardGrid, GridSkeleton, Kicker, ListingCard, ProjectCard, SectionHead } from "./ui";

export default function HomePage() {
  return (
    <>
      {/* Stock photo of Dubai for now: swap public/site/photos/dubai-skyline.webp for our own. */}
      <section className="relative bg-zinc-900 bg-[url('/site/photos/dubai-skyline.webp')] bg-cover bg-center text-white">
        <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-black/10" />
        <div className="relative mx-auto max-w-7xl px-5 pt-28 pb-16 md:pt-44 md:pb-24">
          <Kicker light>Luxe Signature Real Estate · Dubai</Kicker>
          <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight md:text-6xl md:leading-[1.05]">Buy, rent and sell property in Dubai.</h1>
          <HeroSearch />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pt-20">
        <SectionHead kicker="For sale" title="Latest homes" href="/properties" linkLabel="All homes" />
        <div className="mt-8">
          <Suspense fallback={<GridSkeleton swipe />}>
            <LatestHomes />
          </Suspense>
        </div>
      </section>

      <Suspense fallback={null}>
        <Rentals />
      </Suspense>

      <Suspense fallback={null}>
        <Projects />
      </Suspense>

      <Suspense fallback={null}>
        <Areas />
      </Suspense>

      <section className="mx-auto mt-20 max-w-7xl px-5">
        <SectionHead kicker="Visit us" title="Our office" href="/about" linkLabel="About us" />
        <p className="mt-3 text-[15px] text-zinc-600">
          {OFFICE.address.join(", ")} ·{" "}
          <a href={OFFICE.mapHref} target="_blank" rel="noreferrer" className="font-medium text-zinc-950 underline underline-offset-4">
            Directions
          </a>
        </p>
        <div className="mt-8 grid grid-cols-2 gap-2 md:grid-cols-3 md:grid-rows-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/site/office/reception.webp" alt="Reception desk with the Luxe Signature Real Estate sign" loading="lazy" className="col-span-2 aspect-[4/3] w-full rounded-xl object-cover md:row-span-2 md:aspect-auto md:h-full" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/site/office/lounge.webp" alt="Client lounge" loading="lazy" className="aspect-[4/3] w-full rounded-xl object-cover" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/site/office/lounge-window.webp" alt="Seating by the window" loading="lazy" className="aspect-[4/3] w-full rounded-xl object-cover" />
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-7xl px-5">
        <div className="flex flex-wrap items-center justify-between gap-6 rounded-2xl bg-zinc-950 px-6 py-10 md:px-12">
          <h2 className="text-2xl font-semibold tracking-tight text-white md:text-3xl">Selling your property?</h2>
          <div className="flex flex-wrap gap-3">
            <Link href="/sell" className="rounded-lg bg-white px-5 py-3 text-sm font-medium text-zinc-950 hover:bg-zinc-200">
              Get a valuation
            </Link>
            <Link href="/sell#form" className="rounded-lg border border-zinc-700 px-5 py-3 text-sm font-medium text-white hover:bg-zinc-800">
              List your property
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto mt-20 grid max-w-7xl gap-10 px-5 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <SectionHead kicker="Contact" title="Talk to an agent" />
          <dl className="mt-8 space-y-4 text-[15px]">
            <div>
              <dt className="text-xs text-zinc-500">Phone</dt>
              <dd>
                <a href={OFFICE.phoneHref} className="font-medium text-zinc-950 hover:underline">
                  {OFFICE.phone}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Email</dt>
              <dd>
                <a href={`mailto:${OFFICE.email}`} className="font-medium text-zinc-950 hover:underline">
                  {OFFICE.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Office</dt>
              <dd className="text-zinc-800">{OFFICE.address.join(", ")}</dd>
            </div>
          </dl>
        </div>
        <div className="rounded-2xl border border-zinc-200 p-6 md:p-8">
          <EnquiryForm />
        </div>
      </section>
    </>
  );
}

async function Rentals() {
  await connection();
  const { listings } = await siteListings({ purpose: "rent" });
  if (!listings.length) return null;
  return (
    <section className="mx-auto max-w-7xl px-5 pt-20">
      <SectionHead kicker="For rent" title="Homes for rent" href="/rent" linkLabel="All rentals" />
      <div className="mt-8">
        <CardGrid swipe>
          {listings.slice(0, 3).map((l) => (
            <ListingCard key={l.reference} listing={l} />
          ))}
        </CardGrid>
      </div>
    </section>
  );
}

async function LatestHomes() {
  await connection();
  const { listings } = await siteListings();
  if (!listings.length) return <p className="text-sm text-zinc-500">No homes listed right now.</p>;
  return (
    <CardGrid swipe>
      {listings.slice(0, 6).map((l) => (
        <ListingCard key={l.reference} listing={l} />
      ))}
    </CardGrid>
  );
}

async function Projects() {
  await connection();
  const projects = await siteProjects();
  if (!projects.length) return null;
  return (
    <section className="mt-20 bg-zinc-50 py-20">
      <div className="mx-auto max-w-7xl px-5">
        <SectionHead kicker="Off-plan" title="New projects" href="/projects" linkLabel="All projects" />
        <div className="mt-8">
          <CardGrid cols={4} swipe>
            {projects.slice(0, 4).map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </CardGrid>
        </div>
      </div>
    </section>
  );
}

async function Areas() {
  await connection();
  const areas = await siteAreaCounts();
  if (!areas.length) return null;
  return (
    <section className="mx-auto mt-20 max-w-7xl px-5">
      <SectionHead kicker="Areas" title="Browse by community" />
      <ul className="mt-8 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
        {areas.map((a) => (
          <li key={a.name}>
            <Link href={a.homes ? `/properties?area=${encodeURIComponent(a.name)}` : `/projects?q=${encodeURIComponent(a.name)}`} className="flex items-center justify-between border-b border-zinc-200 py-3.5 text-[15px] text-zinc-900 hover:text-zinc-500">
              {a.name}
              <span className="text-xs text-zinc-500 tabular-nums">
                {[a.homes ? `${a.homes} ${a.homes === 1 ? "home" : "homes"}` : null, a.projects ? `${a.projects} ${a.projects === 1 ? "project" : "projects"}` : null].filter(Boolean).join(" · ")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
