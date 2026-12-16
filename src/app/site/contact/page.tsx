import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { siteCompany } from "@/lib/services/website";
import { OFFICE } from "../contact-info";
import { EnquiryForm } from "../enquiry-form";
import { SectionTitle } from "../ui";

export const metadata: Metadata = { title: "Contact us" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const INTERESTS = ["buy", "sell", "offplan", "invest"] as const;

export default function ContactPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="mx-auto max-w-6xl px-5 pt-16">
      <div className="grid gap-14 lg:grid-cols-[1fr_1.2fr]">
        <div>
          <SectionTitle eyebrow="Contact" title="Speak to our team" intro="Send us a message and an agent will contact you shortly." />
          <Suspense fallback={null}>
            <Office />
          </Suspense>
        </div>
        <div className="rounded-sm border border-[#e7e1d6] bg-white p-7 md:p-10">
          <Suspense fallback={<EnquiryForm />}>
            <Form searchParams={searchParams} />
          </Suspense>
        </div>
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

async function Office() {
  await connection();
  const c = await siteCompany();
  const wa = c.whatsapp?.replace(/[^\d]/g, "");
  return (
    <dl className="mt-10 space-y-6 text-sm">
      <div>
        <dt className="text-[11px] tracking-[0.2em] text-[#8a8173] uppercase">Office</dt>
        <dd className="mt-1.5 text-[15px] text-[#1c1a17]">
          {c.legalName}
          <br />
          {OFFICE.address[0]}
          <br />
          {OFFICE.address[1]}
          <br />
          <a href={OFFICE.mapHref} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm text-[#9a7b4f] underline underline-offset-4 hover:text-[#1c1a17]">
            Open in Google Maps
          </a>
        </dd>
      </div>
      <div>
        <dt className="text-[11px] tracking-[0.2em] text-[#8a8173] uppercase">Phone</dt>
        <dd className="mt-1.5">
          <a href={OFFICE.phoneHref} className="text-[15px] text-[#1c1a17] underline decoration-[#c9b38a] underline-offset-4 hover:text-[#9a7b4f]">
            {OFFICE.phone}
          </a>
        </dd>
      </div>
      {wa ? (
        <div>
          <dt className="text-[11px] tracking-[0.2em] text-[#8a8173] uppercase">WhatsApp</dt>
          <dd className="mt-1.5">
            <a href={`https://wa.me/${wa}`} className="text-[15px] text-[#1c1a17] underline decoration-[#c9b38a] underline-offset-4 hover:text-[#9a7b4f]">
              {c.whatsapp}
            </a>
          </dd>
        </div>
      ) : null}
      {c.orn ? (
        <div>
          <dt className="text-[11px] tracking-[0.2em] text-[#8a8173] uppercase">Licensing</dt>
          <dd className="mt-1.5 text-[15px] text-[#1c1a17]">RERA ORN {c.orn}</dd>
        </div>
      ) : null}
    </dl>
  );
}
