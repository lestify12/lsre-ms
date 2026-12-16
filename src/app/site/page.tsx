import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteListings } from "@/lib/services/website";
import { EnquiryForm } from "./enquiry-form";
import { AREAS, Eyebrow, HOME_TYPES, ListingGrid, ListingGridSkeleton, SectionTitle, Skyline, TYPE_LABEL } from "./ui";

const SERVICES = [
  {
    title: "Buy",
    text: "Tell us how you live and what you want to spend. We shortlist homes that fit, arrange viewings around your diary, and handle the offer and transfer through to the keys.",
    href: "/properties",
    cta: "See homes",
  },
  {
    title: "Sell",
    text: "A clear valuation from recent sales, professional photos, and your home in front of serious buyers on the main portals and our own client list.",
    href: "/sell",
    cta: "Sell with us",
  },
  {
    title: "Off-plan",
    text: "New launches from Dubai's established developers, with payment plans explained in plain numbers and the paperwork followed step by step.",
    href: "/contact?interest=offplan",
    cta: "Ask about launches",
  },
  {
    title: "Invest",
    text: "Rental yields, service charges and resale demand compared area by area, so your purchase works as an investment as well as a home.",
    href: "/contact?interest=invest",
    cta: "Talk to an adviser",
  },
];

const PROMISES = [
  { title: "RERA-registered agents", text: "Every agent holds a Real Estate Regulatory Agency broker card, shown on each listing." },
  { title: "Listings with permits", text: "Each home we advertise carries its Dubai Land Department advertising permit." },
  { title: "One point of contact", text: "One agent stays with you from the first call to the transfer at the trustee office." },
  { title: "Straight answers", text: "Prices, fees and timelines in writing before you commit to anything." },
];

export default function HomePage() {
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-[#1c1a17] text-white">
        <Skyline className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%] w-full text-[#d9c7a3]/25" />
        <div className="relative mx-auto max-w-6xl px-5 pt-20 pb-40 md:pt-28 md:pb-52">
          <div className="max-w-3xl motion-safe:animate-rise-in">
            <Eyebrow light>Dubai real estate</Eyebrow>
            <h1 className="mt-5 font-display text-5xl leading-[1.02] font-medium md:text-7xl">Homes in Dubai, chosen with care.</h1>
            <p className="mt-6 max-w-xl text-[16px] leading-7 text-[#cfc6b6]">
              We help families and investors buy, sell and invest in Dubai’s best addresses, with honest advice and agents who know every building.
            </p>
          </div>
          <form action="/properties" className="mt-10 grid max-w-3xl gap-2 rounded-sm bg-[#faf8f4] p-2 text-[#1c1a17] shadow-2xl sm:grid-cols-[1fr_1fr_auto]">
            <label className="sr-only" htmlFor="hero-type">
              Property type
            </label>
            <select id="hero-type" name="type" defaultValue="" className="h-12 rounded-sm bg-transparent px-3 text-[15px] outline-none focus:bg-white">
              <option value="">Any property type</option>
              {HOME_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="hero-beds">
              Bedrooms
            </label>
            <select id="hero-beds" name="beds" defaultValue="" className="h-12 rounded-sm bg-transparent px-3 text-[15px] outline-none focus:bg-white sm:border-s sm:border-[#e7e1d6]">
              <option value="">Any bedrooms</option>
              <option value="0">Studio</option>
              <option value="1">1 bedroom</option>
              <option value="2">2 bedrooms</option>
              <option value="3">3 bedrooms</option>
              <option value="4">4+ bedrooms</option>
            </select>
            <button type="submit" className="h-12 rounded-sm bg-[#1c1a17] px-7 text-sm font-medium tracking-wide text-[#faf8f4] hover:bg-[#3a352d]">
              Search homes
            </button>
          </form>
        </div>
      </section>

      {/* Featured homes */}
      <section className="mx-auto max-w-6xl px-5 pt-24">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionTitle eyebrow="Featured" title="Homes on the market" />
          <Link href="/properties" className="border-b border-[#1c1a17] pb-0.5 text-sm tracking-wide hover:border-[#9a7b4f] hover:text-[#9a7b4f]">
            View all properties
          </Link>
        </div>
        <div className="mt-12">
          <Suspense fallback={<ListingGridSkeleton />}>
            <Featured />
          </Suspense>
        </div>
      </section>

      {/* Services */}
      <section className="mx-auto max-w-6xl px-5 pt-28">
        <SectionTitle eyebrow="What we do" title="Every step of a Dubai property move" />
        <div className="mt-12 grid gap-px overflow-hidden rounded-sm border border-[#e7e1d6] bg-[#e7e1d6] sm:grid-cols-2 lg:grid-cols-4">
          {SERVICES.map((s) => (
            <div key={s.title} className="flex flex-col bg-[#faf8f4] p-7">
              <h3 className="font-display text-3xl text-[#1c1a17]">{s.title}</h3>
              <p className="mt-3 flex-1 text-sm leading-6 text-[#5e574c]">{s.text}</p>
              <Link href={s.href} className="mt-6 text-sm font-medium text-[#9a7b4f] hover:text-[#1c1a17]">
                {s.cta} →
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Areas */}
      <section className="mx-auto max-w-6xl px-5 pt-28">
        <SectionTitle eyebrow="Where we work" title="Dubai's sought-after communities" />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {AREAS.map((a) => (
            <Link
              key={a.name}
              href={`/properties?area=${encodeURIComponent(a.name)}`}
              className="group relative flex min-h-44 flex-col justify-end overflow-hidden rounded-sm bg-gradient-to-br from-[#2a2620] to-[#4a4134] p-6 text-white"
            >
              <Skyline className="absolute inset-x-0 top-0 h-2/3 w-full text-[#d9c7a3]/15 transition-transform duration-700 group-hover:scale-105" />
              <h3 className="relative font-display text-3xl">{a.name}</h3>
              <p className="relative mt-1 text-sm text-[#cfc6b6]">{a.note}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Promises */}
      <section className="mt-28 border-y border-[#e7e1d6] bg-[#f3efe7]">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-[1fr_1.6fr]">
          <SectionTitle eyebrow="Why Luxe Signature" title="Advice you can act on" intro="Dubai moves quickly. We make sure you understand every number and every document before you sign." />
          <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {PROMISES.map((p) => (
              <div key={p.title} className="border-t border-[#d9cfbd] pt-5">
                <h3 className="font-display text-2xl text-[#1c1a17]">{p.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[#5e574c]">{p.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Contact */}
      <section className="mx-auto max-w-6xl px-5 pt-28">
        <div className="grid gap-12 rounded-sm bg-[#1c1a17] p-8 md:p-14 lg:grid-cols-[1fr_1.2fr]">
          <SectionTitle
            light
            eyebrow="Get in touch"
            title="Tell us what you're looking for"
            intro="Leave your details and an agent will call or message you back, as soon as possible."
          />
          <EnquiryForm dark />
        </div>
      </section>
    </>
  );
}

async function Featured() {
  await connection();
  const { listings } = await siteListings();
  if (!listings.length) return <p className="text-sm text-[#6b6458]">New homes are added every week. Check back soon.</p>;
  return <ListingGrid listings={listings.slice(0, 3)} />;
}
