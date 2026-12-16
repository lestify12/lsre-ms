import type { Metadata } from "next";
import Link from "next/link";
import { SectionTitle, Skyline } from "../ui";

export const metadata: Metadata = { title: "About us" };

const VALUES = [
  { title: "Know the market", text: "Our agents specialise by community, so the advice you get comes from people who sell in your building every month." },
  { title: "Say it plainly", text: "Prices, fees, service charges and timelines are explained up front and confirmed in writing." },
  { title: "Do it properly", text: "Every listing has its permit, every agent their RERA card, and every step follows Dubai Land Department rules." },
];

export default function AboutPage() {
  return (
    <>
      <section className="relative overflow-hidden bg-[#1c1a17] text-white">
        <Skyline className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 w-full text-[#d9c7a3]/20" />
        <div className="relative mx-auto max-w-6xl px-5 pt-20 pb-32">
          <SectionTitle
            light
            eyebrow="About Luxe Signature"
            title="A Dubai brokerage built on trust"
            intro="Luxe Signature Real Estate helps buyers, sellers and investors find their way through one of the world's most dynamic property markets."
          />
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-5 pt-24">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.4fr]">
          <SectionTitle eyebrow="How we work" title="Specialists, not generalists" />
          <div className="space-y-5 text-[15px] leading-7 text-[#4a453d]">
            <p>
              We focus on secondary sales and off-plan projects in Dubai’s established communities. Each agent covers a small number of areas in depth: the
              buildings, the developers, the recent prices and what is coming to market next.
            </p>
            <p>
              Whether you are buying your first home, moving up, selling, or building a portfolio, you deal with one agent from the first conversation to the
              transfer at the trustee office.
            </p>
          </div>
        </div>
        <div className="mt-20 grid gap-10 md:grid-cols-3">
          {VALUES.map((v) => (
            <div key={v.title} className="border-t border-[#d9cfbd] pt-6">
              <h3 className="font-display text-3xl">{v.title}</h3>
              <p className="mt-3 text-sm leading-6 text-[#5e574c]">{v.text}</p>
            </div>
          ))}
        </div>
        <div className="mt-20 flex flex-wrap items-center justify-between gap-6 rounded-sm border border-[#e7e1d6] bg-[#f3efe7] px-8 py-10">
          <p className="font-display text-3xl">Ready to talk?</p>
          <Link href="/contact" className="rounded-full bg-[#1c1a17] px-6 py-3 text-sm text-[#faf8f4] hover:bg-[#3a352d]">
            Contact our team
          </Link>
        </div>
      </section>
    </>
  );
}
