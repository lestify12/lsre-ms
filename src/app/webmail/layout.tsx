import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Inter, Jost } from "next/font/google";
import "../globals.css";
import "./mail.css";
import { ServiceWorker } from "@/components/service-worker";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const jost = Jost({ variable: "--font-jost", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Mail", template: "%s · Mail" },
  robots: { index: false },
  manifest: "/webmail/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Mail", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/favicon-32.png", sizes: "32x32" }, { url: "/icons/favicon-64.png", sizes: "64x64" }], apple: "/icons/mail-apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#ffffff", viewportFit: "cover" };

const THEME_SCRIPT = `try{var t=localStorage.getItem("mail-theme")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.mailTheme=d?"dark":"light"}catch(e){}`;

/** The webmail app: its own pages and look, served at email.<domain> (and /webmail on other addresses). */
export default function WebmailLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${jost.variable} lsre-brand h-full`} suppressHydrationWarning>
      <head>
        {/* The chosen look (light, dark or the device's) before anything is drawn, so the page never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="h-full bg-white text-zinc-900 antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
