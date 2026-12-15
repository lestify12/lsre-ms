import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "../globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Mail", template: "%s · Mail" },
  robots: { index: false },
  manifest: "/webmail/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Mail", statusBarStyle: "default" },
  icons: { icon: "/icons/mail-192.png", apple: "/icons/mail-apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#ffffff", viewportFit: "cover" };

/** The webmail app: its own pages and look, served at email.<domain> (and /webmail on other addresses). */
export default function WebmailLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="h-full bg-white text-zinc-900 antialiased">{children}</body>
    </html>
  );
}
