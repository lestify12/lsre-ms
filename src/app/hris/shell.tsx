"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { HrIcon, type HrIconName } from "./icons";
import { cx } from "./ui";

export type HrNavGroup = { label: string; items: { href: string; label: string; icon: HrIconName; badge?: number }[] };

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" || pathname === "/hris" : pathname === href || pathname.startsWith(`${href}/`) || pathname.startsWith(`/hris${href}`);
}

function NavList({ groups, signOut, onNavigate }: { groups: HrNavGroup[]; signOut: ReactNode; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="hr-scroll flex-1 overflow-y-auto px-3 pb-4">
      {groups.map((g) => (
        <div key={g.label} className="mt-5 first:mt-2">
          <p className="mb-1.5 px-3 text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">{g.label}</p>
          <ul className="space-y-0.5">
            {g.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                  className="hr-nav flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                >
                  <HrIcon name={item.icon} className="size-[1.1rem] text-slate-400" />
                  <span className="flex-1">{item.label}</span>
                  {item.badge ? <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{item.badge > 9 ? "9+" : item.badge}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="mt-5">
        <p className="mb-1.5 px-3 text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">Others</p>
        {signOut}
      </div>
    </nav>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-3 px-6 py-5">
      <Image src="/brand/ls-navy.png" alt="" width={482} height={498} className="h-9 w-auto" priority />
      <span className="leading-tight">
        <span className="block text-[15px] font-bold text-slate-900">
          HRIS <span className="text-blue-600">Portal</span>
        </span>
        <span className="block text-[11px] text-slate-400">Luxe Signature</span>
      </span>
    </Link>
  );
}

const DENSITY_EVENT = "hris-density";

function readDensity(): "100" | "80" {
  return document.documentElement.dataset.density === "80" ? "80" : "100";
}

function applyDensity(v: "100" | "80") {
  const root = document.documentElement;
  if (v === "80") root.dataset.density = "80";
  else delete root.dataset.density;
  try {
    localStorage.setItem("hris-density", v);
  } catch {}
  window.dispatchEvent(new Event(DENSITY_EVENT));
}

function subscribeDensity(onChange: () => void) {
  window.addEventListener(DENSITY_EVENT, onChange);
  return () => window.removeEventListener(DENSITY_EVENT, onChange);
}

function Density() {
  const value = useSyncExternalStore(subscribeDensity, readDensity, () => "100" as const);
  const choose = applyDensity;
  return (
    <div className="hidden items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold sm:flex" role="group" aria-label="Display size">
      {(["100", "80"] as const).map((v) => (
        <button key={v} type="button" onClick={() => choose(v)} aria-pressed={value === v} className={cx("rounded-md px-2 py-1", value === v ? "bg-blue-600 text-white" : "text-slate-500 hover:text-slate-800")}>
          {v}%
        </button>
      ))}
    </div>
  );
}

export function HrShell({
  groups,
  title,
  user,
  bell,
  signOut,
  children,
}: {
  groups: HrNavGroup[];
  title: Record<string, string>;
  user: { name: string; role: string; initials: string; color: string; profileHref: string };
  bell: ReactNode;
  signOut: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const key = Object.keys(title)
    .filter((href) => isActive(pathname, href))
    .sort((a, b) => b.length - a.length)[0];
  return (
    <div className="hr-zoom">
      <div className="hr-shell flex overflow-hidden">
        <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-100 bg-white lg:flex">
          <Brand />
          <NavList groups={groups} signOut={signOut} />
        </aside>
        {open ? (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
            <button type="button" aria-label="Close menu" className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
            <aside className="relative flex h-full w-72 flex-col bg-white shadow-xl">
              <Brand />
              <NavList groups={groups} signOut={signOut} onNavigate={() => setOpen(false)} />
            </aside>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-100 bg-white px-4 sm:px-6">
            <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Menu">
              <HrIcon name="menu" />
            </button>
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-slate-900">{key ? title[key] : "HRIS"}</h1>
            <Density />
            {bell}
            <Link href={user.profileHref} className="flex items-center gap-2.5 rounded-xl py-1 pr-1 pl-1 hover:bg-slate-50 sm:pr-3">
              <span className="grid size-9 place-items-center rounded-full text-xs font-bold text-white" style={{ background: user.color }}>
                {user.initials}
              </span>
              <span className="hidden leading-tight sm:block">
                <span className="block text-[13px] font-semibold text-slate-900">{user.name}</span>
                <span className="block text-[11px] text-slate-400">{user.role}</span>
              </span>
            </Link>
          </header>
          <main className="hr-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
        </div>
      </div>
    </div>
  );
}
