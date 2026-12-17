"use client";

import Link from "next/link";
import { useState } from "react";

const TABS = [
  { id: "buy", label: "Buy", action: "/properties", placeholder: "Search by community or building" },
  { id: "rent", label: "Rent", action: "/rent", placeholder: "Search by community or building" },
  { id: "offplan", label: "Off-plan", action: "/projects", placeholder: "Search by project, community or developer" },
  { id: "valuation", label: "Valuation", action: "/sell", placeholder: "" },
] as const;

/** The home page search: Buy or Rent (homes), Off-plan (projects) or Valuation (to the sell page). */
export function HeroSearch() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("buy");
  const current = TABS.find((t) => t.id === tab)!;
  return (
    <div className="mt-8 max-w-2xl">
      <div role="tablist" aria-label="Search" className="flex gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={
              tab === t.id
                ? "rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-950"
                : "rounded-lg bg-white/15 px-4 py-2 text-sm font-medium text-white backdrop-blur hover:bg-white/25"
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "valuation" ? (
        <Link href="/sell#form" className="mt-3 flex h-14 items-center justify-between rounded-xl bg-white ps-5 pe-2 text-[15px] text-zinc-600">
          Find out what your property is worth
          <span className="rounded-lg bg-zinc-950 px-5 py-2.5 text-sm font-medium text-white">Get a valuation</span>
        </Link>
      ) : (
        <form action={current.action} className="mt-3 flex h-14 items-center rounded-xl bg-white ps-5 pe-2">
          <label htmlFor="hero-q" className="sr-only">
            {current.placeholder}
          </label>
          <input id="hero-q" name="q" placeholder={current.placeholder} maxLength={80} className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-zinc-900 outline-none placeholder:text-zinc-500" />
          <button type="submit" className="rounded-lg bg-zinc-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-800">
            Search
          </button>
        </form>
      )}
    </div>
  );
}
