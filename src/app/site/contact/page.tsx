import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteCompany } from "@/lib/services/website";
import { OFFICE } from "../contact-info";
import { EnquiryForm } from "../enquiry-form";

export const metadata: Metadata = { title: "Contact us" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const INTERESTS = ["buy", "rent", "sell", "offplan", "invest"] as const;

export default function ContactPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="mx-auto max-w-7xl px-5 pt-10 md:pt-14">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 md:text-[40px]">Contact</h1>
      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_1.2fr]">
        <Suspense fallback={null}>
          <Office />
        </Suspense>
        <div className="rounded-xl border border-zinc-200 p-5 md:p-6">
          <Suspense fallback={<EnquiryForm />}>
            <Form searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
      <div className="mt-12 aspect-[4/3] overflow-hidden rounded-xl md:aspect-[21/9]">
        {/* eslint-disable-next-line @next/next/no-img-element -- static photo */}
        <img src="/site/office/lounge.webp" alt="Our office on Palm Jumeirah" loading="lazy" className="h-full w-full object-cover" />
      </div>
    </div>
  );
}

async function Form({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.interest) ? sp.interest[0] : sp.interest;
  const interest = INTERESTS.find((i) => i === raw);
  return <EnquiryForm interest={interest} />;
}

const dt = "text-[12px] text-zinc-500";
const link = "text-[17px] font-medium text-zinc-950 underline-offset-4 hover:underline";

async function Office() {
  await connection();
  const c = await siteCompany();
  const wa = c.whatsapp?.replace(/[^\d]/g, "");
  return (
    <dl className="space-y-5">
      <div>
        <dt className={dt}>Phone</dt>
        <dd>
          <a href={OFFICE.phoneHref} className={link}>
            {OFFICE.phone}
          </a>
        </dd>
      </div>
      <div>
        <dt className={dt}>Email</dt>
        <dd>
          <a href={`mailto:${OFFICE.email}`} className={link}>
            {OFFICE.email}
          </a>
        </dd>
      </div>
      {wa ? (
        <div>
          <dt className={dt}>WhatsApp</dt>
          <dd>
            <a href={`https://wa.me/${wa}`} className={link}>
              {c.whatsapp}
            </a>
          </dd>
        </div>
      ) : null}
      <div>
        <dt className={dt}>Office</dt>
        <dd className="text-[15px] text-zinc-900">
          {OFFICE.address[0]}
          <br />
          {OFFICE.address[1]}
          <br />
          <a href={OFFICE.mapHref} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm text-zinc-600 underline underline-offset-4 hover:text-zinc-950">
            Google Maps
          </a>
        </dd>
      </div>
      <div>
        <dt className={dt}>Company</dt>
        <dd className="text-[15px] text-zinc-900">
          {c.legalName}
          {c.orn ? <span className="block text-zinc-500">RERA ORN {c.orn}</span> : null}
        </dd>
      </div>
    </dl>
  );
}
