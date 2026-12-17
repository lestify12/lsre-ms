import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteCompany } from "@/lib/services/website";
import { OFFICE } from "../contact-info";

export const metadata: Metadata = { title: "About us" };

const SERVICES = [
  ["Sales", "Residential and commercial property, ready and off-plan."],
  ["Leasing", "Homes, offices and shops for tenants and landlords."],
  ["Property owners", "Valuation, marketing and finding the right buyer or tenant."],
];

const OFFICE_PHOTOS = [
  ["lounge", "The office lounge and reception"],
  ["reception-side", "Reception desk"],
  ["lounge-window", "Seating by the window"],
  ["sofa-corner", "Client seating area"],
  ["mosaic-wall", "Mosaic wall in the lobby"],
  ["sculptures", "Sculptures in the lobby"],
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-7xl px-5 pt-10 md:pt-14">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 md:text-[40px]">About us</h1>
      <p className="mt-4 max-w-3xl text-[19px] leading-8 text-zinc-900">
        Luxe Signature Real Estate offers a complete range of real estate services in Dubai: sales and leasing of residential and commercial property.
      </p>

      <div className="mt-8 aspect-[4/3] overflow-hidden rounded-xl md:aspect-[21/9]">
        {/* eslint-disable-next-line @next/next/no-img-element -- static photo */}
        <img src="/site/office/reception.webp" alt="Reception at the Luxe Signature Real Estate office" className="h-full w-full object-cover object-[center_45%]" />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <div className="max-w-2xl space-y-4 text-[16px] leading-7 text-zinc-700">
          <p>
            Every consultant on our team is registered and certified with RERA, the Real Estate Regulatory Authority of the Dubai Land Department. Over the years
            we have built a wide network of clients and property owners.
          </p>
          <p>
            Dubai’s market moves fast. Our team keeps up with it, so the advice you get is based on what is selling and renting today.
          </p>
          <p>
            Our clients come first. We deal with every one of them with honesty, integrity and fairness, and many past clients still work with us today.
          </p>
        </div>
        <Suspense fallback={null}>
          <Facts />
        </Suspense>
      </div>

      <h2 className="mt-14 text-2xl font-semibold tracking-tight text-zinc-950">What we do</h2>
      <ul className="mt-5 grid gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200 md:grid-cols-3">
        {SERVICES.map(([title, text]) => (
          <li key={title} className="bg-white p-5">
            <p className="font-semibold text-zinc-950">{title}</p>
            <p className="mt-1 text-sm text-zinc-600">{text}</p>
          </li>
        ))}
      </ul>

      <div className="mt-14 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl bg-zinc-950 p-6 text-white md:p-8">
          <p className="text-[13px] font-medium text-zinc-400">Our vision</p>
          <p className="mt-2 text-lg leading-7">To be the premier and preferred real estate company in the UAE, held to the highest standards in the market.</p>
        </div>
        <div className="rounded-xl bg-zinc-100 p-6 md:p-8">
          <p className="text-[13px] font-medium text-zinc-500">Our mission</p>
          <p className="mt-2 text-lg leading-7 text-zinc-950">
            To give every client outstanding service in Dubai’s property market, with complete honesty, and to keep improving it.
          </p>
        </div>
      </div>

      <h2 className="mt-14 text-2xl font-semibold tracking-tight text-zinc-950">Our office</h2>
      <p className="mt-1 text-[15px] text-zinc-600">{OFFICE.address.join(", ")}</p>
      <ul className="mt-5 grid grid-cols-2 gap-2 md:grid-cols-3">
        {OFFICE_PHOTOS.map(([src, alt]) => (
          <li key={src} className="aspect-[4/3] overflow-hidden rounded-xl">
            {/* eslint-disable-next-line @next/next/no-img-element -- static photo */}
            <img src={`/site/office/${src}.webp`} alt={alt} loading="lazy" className="h-full w-full object-cover" />
          </li>
        ))}
      </ul>

      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/contact" className="rounded-lg bg-zinc-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-800">
          Contact us
        </Link>
        <a href={OFFICE.phoneHref} className="rounded-lg border border-zinc-300 px-5 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-100">
          {OFFICE.phone}
        </a>
      </div>
    </div>
  );
}

async function Facts() {
  await connection();
  const c = await siteCompany();
  const rows: [string, string][] = [
    ["Company", c.legalName],
    ...(c.orn ? [["RERA ORN", c.orn] as [string, string]] : []),
    ["Services", "Sales and leasing"],
    ["Property", "Residential and commercial"],
    ["Office", OFFICE.address.join(", ")],
  ];
  return (
    <dl className="self-start border-s border-t border-zinc-200">
      {rows.map(([k, v]) => (
        <div key={k} className="border-e border-b border-zinc-200 px-4 py-3">
          <dt className="text-[12px] text-zinc-500">{k}</dt>
          <dd className="mt-0.5 text-[15px] font-medium text-zinc-950">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
