import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Geist } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import "../globals.css";
import { connection } from "next/server";
import { siteCompany } from "@/lib/services/website";
import { MobileNav } from "./mobile-nav";
import { OFFICE } from "./contact-info";
import { NAV } from "./nav";
import { Wordmark } from "./ui";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const display = Cormorant_Garamond({ variable: "--font-cormorant", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: { default: "Luxe Signature Real Estate · Dubai", template: "%s · Luxe Signature Real Estate" },
  description: "Homes for sale and off-plan projects in Dubai, with RERA-registered agents.",
  // A draft for testing: search engines must not list it yet.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#faf8f4" };

/** The company website: its own pages and look, served at test.<domain> while it is a draft. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`}>
      <body className="min-h-screen bg-[#faf8f4] font-sans text-[#1c1a17] antialiased">
        <div className="bg-[#1c1a17] px-4 py-1.5 text-center text-[11px] tracking-wide text-[#d9c7a3]">
          Draft website for testing. Listings marked “Sample” are examples, not real homes.
        </div>
        <header className="sticky top-0 z-30 border-b border-[#e7e1d6] bg-[#faf8f4]/95 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-5">
            <Link href="/" aria-label="Luxe Signature Real Estate, home">
              <Wordmark />
            </Link>
            <nav aria-label="Main" className="ms-auto hidden items-center gap-7 text-[13px] tracking-wide text-[#4a453d] md:flex">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="hover:text-[#1c1a17]">
                  {n.label}
                </Link>
              ))}
              <Link href="/contact" className="rounded-full bg-[#1c1a17] px-4 py-2 text-[13px] text-[#faf8f4] hover:bg-[#3a352d]">
                Enquire
              </Link>
            </nav>
            <MobileNav />
          </div>
        </header>
        <main>{children}</main>
        <footer className="mt-24 bg-[#1c1a17] text-[#cfc6b6]">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
            <div>
              <Wordmark light />
              <p className="mt-4 max-w-sm text-sm leading-6 text-[#a89f8f]">
                Buying, selling and investing in Dubai property, with agents registered with the Real Estate Regulatory Agency (RERA).
              </p>
            </div>
            <div>
              <p className="text-[11px] tracking-[0.2em] text-[#d9c7a3] uppercase">Explore</p>
              <ul className="mt-4 space-y-2 text-sm">
                {NAV.map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} className="hover:text-white">
                      {n.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[11px] tracking-[0.2em] text-[#d9c7a3] uppercase">Office</p>
              <Suspense fallback={<p className="mt-4 text-sm">{OFFICE.address.join(", ")}</p>}>
                <FooterCompany />
              </Suspense>
            </div>
          </div>
          <div className="border-t border-white/10">
            <p className="mx-auto max-w-6xl px-5 py-5 text-xs text-[#8a8173]">Luxe Signature Real Estate. All rights reserved.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}

async function FooterCompany() {
  await connection();
  const c = await siteCompany();
  return (
    <div className="mt-4 space-y-1.5 text-sm">
      <p className="text-white">{c.legalName}</p>
      <p>
        {OFFICE.address[0]}
        <br />
        {OFFICE.address[1]}
      </p>
      <p>
        <a href={OFFICE.phoneHref} className="hover:text-white">
          {OFFICE.phone}
        </a>
      </p>
      {c.whatsapp ? <p>WhatsApp {c.whatsapp}</p> : null}
      {c.orn ? <p>RERA ORN {c.orn}</p> : null}
    </div>
  );
}
