import type { Metadata, Viewport } from "next";
import { Geist, Inter, Jost, Noto_Sans_Arabic } from "next/font/google";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import "../globals.css";
import { siteCompany } from "@/lib/services/website";
import { OFFICE } from "./contact-info";
import { MobileNav } from "./mobile-nav";
import { NAV } from "./nav";
import { Wordmark } from "./ui";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
// Headings: stand-in for the brand's Arboria until its web font files are added.
const jost = Jost({ variable: "--font-jost", subsets: ["latin"] });
// The shared font lists name it; it is only downloaded if a page shows Arabic text.
const arabic = Noto_Sans_Arabic({ variable: "--font-arabic", subsets: ["arabic"], preload: false });

export const metadata: Metadata = {
  title: { default: "Luxe Signature Real Estate · Dubai", template: "%s · Luxe Signature Real Estate" },
  description: "Homes for sale and off-plan projects in Dubai.",
  // A draft for testing: search engines must not list it yet.
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: "/site/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/site/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/site/apple-touch-icon.png",
  },
};

export const viewport: Viewport = { themeColor: "#ffffff" };

/** The company website: its own pages and look, served at test.<domain> while it is a draft. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${inter.variable} ${jost.variable} ${arabic.variable} lsre-brand`}>
      <body className="min-h-screen bg-white font-sans text-zinc-900 antialiased">
        <div className="bg-amber-100 px-4 py-1 text-center text-[11px] text-amber-900">Draft site for testing</div>
        <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-8 px-5">
            <Link href="/" aria-label="Luxe Signature Real Estate, home">
              <Wordmark />
            </Link>
            <nav aria-label="Main" className="hidden items-center gap-6 text-sm text-zinc-700 lg:flex">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="hover:text-zinc-950">
                  {n.label}
                </Link>
              ))}
            </nav>
            <a href={OFFICE.phoneHref} className="ms-auto hidden text-sm font-medium text-zinc-950 tabular-nums sm:block">
              {OFFICE.phone}
            </a>
            <Link href="/contact" className="hidden rounded-full bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 lg:block">
              Enquire
            </Link>
            <MobileNav />
          </div>
        </header>
        <main>{children}</main>
        <footer className="mt-24 bg-brand-700 text-zinc-400">
          <div className="mx-auto grid max-w-7xl gap-10 px-5 py-12 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Wordmark stacked />
            </div>
            <ul className="space-y-2">
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className="hover:text-white">
                    {n.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/privacy" className="hover:text-white">
                  Privacy policy
                </Link>
              </li>
            </ul>
            <div className="space-y-2">
              <p>{OFFICE.address[0]}</p>
              <p>{OFFICE.address[1]}</p>
              <p>
                <a href={OFFICE.phoneHref} className="text-white hover:underline">
                  {OFFICE.phone}
                </a>
              </p>
              <p>
                <a href={`mailto:${OFFICE.email}`} className="text-white hover:underline">
                  {OFFICE.email}
                </a>
              </p>
            </div>
            <Suspense fallback={null}>
              <FooterLicence />
            </Suspense>
          </div>
        </footer>
        <Suspense fallback={null}>
          <WhatsAppButton />
        </Suspense>
      </body>
    </html>
  );
}

async function FooterLicence() {
  await connection();
  const c = await siteCompany();
  return (
    <div className="space-y-2">
      <p className="text-white">{c.legalName}</p>
      {c.orn ? <p>RERA ORN {c.orn}</p> : null}
    </div>
  );
}

/** Bottom-right chat button, when the company WhatsApp number is set in the CRM. */
async function WhatsAppButton() {
  await connection();
  const c = await siteCompany();
  const wa = c.whatsapp?.replace(/[^\d]/g, "");
  if (!wa) return null;
  return (
    <a
      href={`https://wa.me/${wa}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp"
      className="fixed end-5 bottom-5 z-40 grid size-14 place-items-center rounded-full bg-[#25d366] text-white shadow-lg hover:brightness-95"
    >
      <svg viewBox="0 0 24 24" className="size-7" fill="currentColor" aria-hidden>
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4a.5.5 0 0 0 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.6a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z" />
      </svg>
    </a>
  );
}
