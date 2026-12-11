"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { signOutAction } from "@/lib/auth/actions";
import { cn } from "./ui";

export type NavItem = { href: string; label: string; section?: string };

export function SidebarNav({
  items,
  userName,
  roleLabel,
}: {
  items: NavItem[];
  userName: string;
  roleLabel: string;
}) {
  const { m, locale } = useI18n();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const otherLocale = locale === "ar" ? "en" : "ar";
  const switchHref = pathname.replace(/^\/(en|ar)(?=\/|$)/, `/${otherLocale}`);

  const isActive = (href: string) => (href === `/${locale}` ? pathname === href : pathname.startsWith(href));

  const nav = (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {items.map((item, index) => {
        const header = item.section && item.section !== items[index - 1]?.section ? item.section : undefined;
        return (
          <div key={item.href}>
            {header ? (
              <div className="mt-4 mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{header}</div>
            ) : null}
            <Link
              href={item.href}
              onClick={() => setOpen(false)}
              className={cn(
                "block rounded-md px-3 py-2 text-sm font-medium",
                isActive(item.href) ? "bg-teal-50 text-teal-800" : "text-slate-700 hover:bg-slate-100",
              )}
            >
              {item.label}
            </Link>
          </div>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="border-t border-slate-200 p-3 text-sm">
      <div className="truncate font-medium text-slate-900">{userName}</div>
      <div className="mb-2 text-xs text-slate-500">{roleLabel}</div>
      <div className="flex items-center justify-between gap-2">
        <Link href={switchHref} className="text-teal-700 hover:underline" lang={otherLocale}>
          {m.nav.language}
        </Link>
        <form action={signOutAction}>
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" className="text-slate-600 hover:text-slate-900 hover:underline">
            {m.nav.signOut}
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 lg:hidden">
        <span className="font-semibold text-teal-800">{m.app.name}</span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          {m.nav.menu}
        </button>
      </header>
      {open ? <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setOpen(false)} /> : null}
      <aside
        className={cn(
          "fixed inset-y-0 start-0 z-40 flex w-64 shrink-0 flex-col border-e border-slate-200 bg-white transition-transform lg:sticky lg:top-0 lg:h-screen",
          !open && "max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full",
        )}
      >
        <div className="flex h-14 items-center border-b border-slate-200 px-5">
          <Link href={`/${locale}`} className="text-lg font-semibold text-teal-800">
            {m.app.name}
          </Link>
        </div>
        {nav}
        {footer}
      </aside>
    </>
  );
}
