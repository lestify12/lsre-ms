import type { Metadata } from "next";
import { OFFICE } from "../contact-info";
import { EnquiryForm } from "../enquiry-form";

export const metadata: Metadata = { title: "Sell your property" };

const STEPS = [
  ["Valuation", "Price based on recent sales in your building."],
  ["Form A & permit", "RERA listing agreement and DLD advertising permit."],
  ["Marketing", "Photos, portals and our buyer list."],
  ["Offer to transfer", "Negotiation, Form F and transfer at the trustee."],
];

export default function SellPage() {
  return (
    <div className="mx-auto max-w-7xl px-5 pt-10 md:pt-14">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 md:text-[40px]">Sell your property</h1>
      <ol className="mt-8 grid gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="bg-white p-5">
            <p className="text-[13px] font-medium text-zinc-400 tabular-nums">{i + 1}</p>
            <p className="mt-1 font-semibold text-zinc-950">{title}</p>
            <p className="mt-1 text-sm text-zinc-600">{text}</p>
          </li>
        ))}
      </ol>
      <div id="form" className="mt-14 grid scroll-mt-24 gap-10 lg:grid-cols-[1fr_1.2fr]">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-zinc-950">Get a free valuation</h2>
          <a href={OFFICE.phoneHref} className="mt-2 block text-[15px] text-zinc-600 hover:text-zinc-950">
            Or call {OFFICE.phone}
          </a>
        </div>
        <div className="rounded-xl border border-zinc-200 p-5 md:p-6">
          <EnquiryForm interest="sell" submitLabel="Request valuation" />
        </div>
      </div>
    </div>
  );
}
