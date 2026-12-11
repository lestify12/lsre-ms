import Link from "next/link";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";

/** Frame for portal pages: company name, language switch and (when signed in) the client's name and sign-out. */
export function PortalShell({
  locale,
  m,
  switchPath,
  account,
  children,
}: {
  locale: Locale;
  m: Messages;
  /** Path after the locale, for the language link. */
  switchPath: string;
  account?: ReactNode;
  children: ReactNode;
}) {
  const other = locale === "ar" ? "en" : "ar";
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href={`/${locale}/portal`} className="font-semibold text-teal-800">
            {m.app.name} · {m.portal.title}
          </Link>
          <div className="flex items-center gap-4 text-sm">
            {account}
            <Link href={`/${other}${switchPath}`} lang={other} className="text-teal-700 hover:underline">
              {m.nav.language}
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl p-4 sm:p-6">{children}</main>
    </div>
  );
}
