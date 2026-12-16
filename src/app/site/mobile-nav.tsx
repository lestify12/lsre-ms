"use client";

import Link from "next/link";
import { useState } from "react";
import { NAV } from "./nav";

/** The menu on phones: a button that opens the links under the header. */
export function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <div className="ms-auto sm:ms-0 lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((o) => !o)}
        className="grid size-10 place-items-center rounded-full text-zinc-950 hover:bg-zinc-100"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
          {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 8h16M4 16h16" />}
        </svg>
      </button>
      {open ? (
        <nav aria-label="Main" className="absolute inset-x-0 top-16 border-b border-zinc-200 bg-white px-5 pb-6 shadow-sm">
          <ul className="divide-y divide-zinc-100">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} onClick={() => setOpen(false)} className="block py-3.5 text-lg font-medium text-zinc-950">
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/contact" onClick={() => setOpen(false)} className="mt-4 block rounded-full bg-zinc-950 py-3 text-center text-sm font-medium text-white">
            Enquire
          </Link>
        </nav>
      ) : null}
    </div>
  );
}
