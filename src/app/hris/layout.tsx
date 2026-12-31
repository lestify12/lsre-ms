import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "../globals.css";
import "./hris.css";
import { SavedToast } from "@/components/drawer";
import { I18nProvider } from "@/i18n/client";
import { getMessages } from "@/i18n/messages";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "LSRE HRIS", template: "%s · LSRE HRIS" },
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "LSRE HRIS", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/favicon-32.png", sizes: "32x32" }, { url: "/icons/favicon-64.png", sizes: "64x64" }], apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#0a1a3f" };

// The chosen size (100% or 80%) before anything is drawn.
const DENSITY_SCRIPT = `try{if(localStorage.getItem("hris-density")==="80")document.documentElement.dataset.density="80"}catch(e){}`;

/** The HRIS: its own pages and look, served at hris.<domain>, on the CRM's accounts and database. */
export default function HrisLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} hris h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: DENSITY_SCRIPT }} />
      </head>
      <body className="h-full text-slate-700">
        <I18nProvider locale="en" messages={getMessages("en")}>
          {children}
          <SavedToast />
        </I18nProvider>
      </body>
    </html>
  );
}
