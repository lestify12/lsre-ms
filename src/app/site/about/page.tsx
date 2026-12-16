import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteCompany } from "@/lib/services/website";
import { OFFICE } from "../contact-info";

export const metadata: Metadata = { title: "About us" };

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-7xl px-5 pt-10 md:pt-14">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 md:text-[40px]">About us</h1>
      <p className="mt-4 max-w-2xl text-[17px] leading-7 text-zinc-700">
        Luxe Signature Real Estate is a Dubai brokerage for secondary homes and off-plan projects. Our office is on Palm Jumeirah.
      </p>
      <Suspense fallback={null}>
        <Facts />
      </Suspense>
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
    ["Office", OFFICE.address.join(", ")],
    ["Focus", "Secondary sales, off-plan"],
  ];
  return (
    <dl className="mt-10 grid max-w-3xl border-s border-t border-zinc-200 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="border-e border-b border-zinc-200 px-4 py-3">
          <dt className="text-[12px] text-zinc-500">{k}</dt>
          <dd className="mt-0.5 text-[15px] font-medium text-zinc-950">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
