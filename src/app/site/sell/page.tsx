import type { Metadata } from "next";
import { EnquiryForm } from "../enquiry-form";
import { SectionTitle } from "../ui";

export const metadata: Metadata = { title: "Sell your property" };

const STEPS = [
  { n: "01", title: "Valuation", text: "We visit your home and give you a price backed by recent sales in your building and community." },
  { n: "02", title: "Paperwork", text: "We sign the RERA listing agreement (Form A) with you and apply for the Dubai Land Department advertising permit." },
  { n: "03", title: "Marketing", text: "Professional photos and a clear description, then your home on the main property portals and with our own buyers." },
  { n: "04", title: "Offers to transfer", text: "We negotiate for you, prepare the sale agreement (Form F) and see the sale through to the transfer." },
];

export default function SellPage() {
  return (
    <div className="mx-auto max-w-6xl px-5 pt-16">
      <SectionTitle
        eyebrow="Sell with us"
        title="Sell your Dubai property with confidence"
        intro="From the first valuation to the day of transfer, one agent handles your sale and keeps you informed at every step."
      />
      <ol className="mt-14 grid gap-px overflow-hidden rounded-sm border border-[#e7e1d6] bg-[#e7e1d6] sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s) => (
          <li key={s.n} className="bg-[#faf8f4] p-7">
            <p className="font-display text-4xl text-[#c9b38a]">{s.n}</p>
            <h2 className="mt-4 font-display text-2xl">{s.title}</h2>
            <p className="mt-2 text-sm leading-6 text-[#5e574c]">{s.text}</p>
          </li>
        ))}
      </ol>
      <div className="mt-20 grid gap-12 lg:grid-cols-[1fr_1.2fr]">
        <SectionTitle eyebrow="Free valuation" title="Find out what your home is worth" intro="Share a few details and an agent will be in touch to arrange a visit." />
        <EnquiryForm interest="sell" submitLabel="Request a valuation" />
      </div>
    </div>
  );
}
