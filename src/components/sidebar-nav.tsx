"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { signOutAction } from "@/lib/auth/actions";
import { SignOutButton } from "./sign-out-button";
import { Icon, type IconName } from "./icons";
import { Avatar, cn } from "./ui";

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  section: string;
  count?: number;
  /** Path prefix that marks the item active, when not its href. */
  match?: string;
  /** A plain link that leaves the CRM (e.g. to the HRIS): never prefetched. */
  external?: boolean;
};

function Count({ n }: { n: number }) {
  return (
    <span className="ms-auto min-w-5 rounded-md bg-orange-500 px-1.5 py-px text-center text-[0.6875rem] font-semibold text-white tabular-nums">
      {n > 99 ? "99+" : n}
    </span>
  );
}

function BellLink({ href, unread, label, dark = false }: { href: string; unread: number; label: string; dark?: boolean }) {
  return (
    <Link
      href={href}
      className={cn(
        "relative grid size-11 place-items-center rounded-lg border lg:size-9",
        dark ? "border-white/15 bg-white/5 text-white/85 hover:bg-white/10 hover:text-white" : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50",
      )}
      aria-label={unread > 0 ? `${label} (${unread})` : label}
    >
      <Icon name="bell" className="size-[1.125rem]" />
      {unread > 0 ? (
        <span className={cn("absolute -top-1.5 -end-1.5 min-w-4.5 rounded-full bg-orange-500 px-1 text-center text-[0.625rem] leading-4.5 font-semibold text-white tabular-nums ring-2", dark ? "ring-brand-700" : "ring-white")}>
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}

function useLocaleSwitch() {
  const { locale } = useI18n();
  const pathname = usePathname();
  const otherLocale = locale === "ar" ? "en" : "ar";
  return { otherLocale, switchHref: pathname.replace(/^\/(en|ar)(?=\/|$)/, `/${otherLocale}`) };
}

/** The Luxe Signature Real Estate logo; `dark` for the navy sidebar (off-white logo), else navy. */
function Logo({ href, name, dark = false }: { href: string; name: string; dark?: boolean }) {
  return (
    <Link href={href} className="flex items-center" dir="ltr" aria-label={name}>
      <Image
        src={dark ? "/brand/logo-wide-light.png" : "/brand/logo-wide-navy.png"}
        alt="Luxe Signature Real Estate"
        width={1000}
        height={169}
        className="h-7 w-auto"
        priority
      />
    </Link>
  );
}

export function SidebarNav({
  items,
  userName,
  roleLabel,
  unread = 0,
}: {
  items: NavItem[];
  userName: string;
  roleLabel: string;
  /** Unread notifications, shown on the phone header. */
  unread?: number;
}) {
  const { m, locale } = useI18n();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { otherLocale, switchHref } = useLocaleSwitch();

  // The most specific item wins, so /marketing/leads does not also light up /marketing.
  const matches = (href: string) => (href === `/${locale}` ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  const key = (i: (typeof items)[number]) => i.match ?? i.href;
  const current = items.filter((i) => matches(key(i))).sort((a, b) => key(b).length - key(a).length)[0]?.href;
  const isActive = (href: string) => href === current;

  const nav = (
    <nav className="nav-scroll flex-1 overflow-y-auto px-3 py-3">
      {items.map((item, index) => {
        const header = item.section !== items[index - 1]?.section ? item.section : undefined;
        const active = isActive(item.href);
        return (
          <div key={item.href}>
            {header ? (
              <div className={cn("mb-1 px-2.5 font-display text-[0.6875rem] font-medium tracking-[0.14em] text-white/40 uppercase", index > 0 && "mt-5")}>{header}</div>
            ) : null}
            {item.external ? (
              <a href={item.href} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white">
                <Icon name={item.icon} className="size-[1.125rem] shrink-0 text-white/45" />
                <span className="truncate">{item.label}</span>
              </a>
            ) : (
              <Link
                href={item.href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm",
                  active ? "bg-white/10 font-medium text-white" : "text-white/70 hover:bg-white/5 hover:text-white",
                )}
              >
                <Icon name={item.icon} className={cn("size-[1.125rem] shrink-0", active ? "text-white" : "text-white/45")} />
                <span className="truncate">{item.label}</span>
                {item.count ? <Count n={item.count} /> : null}
              </Link>
            )}
          </div>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="border-t border-white/10 p-3">
      <div className="flex items-center gap-2.5 px-1">
        <Avatar name={userName} className="size-8 rounded-full text-xs" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-white">{userName}</div>
          <div className="truncate text-xs text-white/50">{roleLabel}</div>
        </div>
        <form action={signOutAction}>
          <input type="hidden" name="locale" value={locale} />
          <SignOutButton label={m.nav.signOut} pendingLabel={m.nav.signingOut} dark />
        </form>
      </div>
      <Link href={switchHref} lang={otherLocale} className="mt-2 flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-white/70 hover:bg-white/5 lg:hidden">
        <Icon name="globe" className="size-4 text-white/45" />
        {m.nav.language}
      </Link>
    </div>
  );

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-zinc-200 bg-white/95 px-4 backdrop-blur lg:hidden">
        <Logo href={`/${locale}`} name={m.app.name} />
        <span className="flex-1" />
        <BellLink href={`/${locale}/notifications`} unread={unread} label={m.nav.notifications} />
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="h-11 rounded-lg border border-zinc-200 px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          {m.nav.menu}
        </button>
      </header>
      {open ? <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setOpen(false)} /> : null}
      <aside
        className={cn(
          "fixed inset-y-0 start-0 z-40 flex w-64 shrink-0 flex-col bg-brand-700 transition-transform lg:sticky lg:top-0 lg:h-screen lg:w-60",
          !open && "max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full",
        )}
      >
        <div className="flex h-14 items-center border-b border-white/10 px-5">
          <Logo href={`/${locale}`} name={m.app.name} dark />
        </div>
        {nav}
        {footer}
      </aside>
    </>
  );
}

/** Desktop bar above the page, in navy to run on from the sidebar: client search, language and notifications. */
export function TopBar({ unread, canSearch }: { unread: number; canSearch: boolean }) {
  const { m, locale } = useI18n();
  const { otherLocale, switchHref } = useLocaleSwitch();
  return (
    <div className="sticky top-0 z-20 hidden h-14 items-center gap-3 border-b border-white/10 bg-brand-700 px-6 lg:flex">
      {canSearch ? (
      <form action={`/${locale}/contacts`} role="search" className="relative w-full max-w-md">
        <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-white/50" />
        <input
          type="search"
          name="q"
          placeholder={m.nav.searchClients}
          aria-label={m.nav.searchClients}
          className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.07] ps-9 pe-3 text-sm text-white placeholder:text-white/50 hover:border-white/20 hover:bg-white/10 focus:border-white/30 focus:bg-white/[0.12] focus:outline-none [&::-webkit-search-cancel-button]:[filter:grayscale(1)_invert(1)]"
        />
      </form>
      ) : null}
      <span className="flex-1" />
      <Link
        href={switchHref}
        lang={otherLocale}
        className="flex h-9 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-white/85 hover:bg-white/10 hover:text-white"
      >
        <Icon name="globe" className="size-4 text-white/50" />
        {m.nav.language}
      </Link>
      <BellLink href={`/${locale}/notifications`} unread={unread} label={m.nav.notifications} dark />
    </div>
  );
}
