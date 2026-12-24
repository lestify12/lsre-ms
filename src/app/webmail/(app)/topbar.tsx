"use client";

import Image from "next/image";
import { AccountSwitcher } from "./sign-out";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useMail } from "../mail-context";
import { decodeFolder, Icon, ICON, listHref } from "../ui";

/** Search within the open folder. */
export function SearchBox({ className = "" }: { className?: string }) {
  const params = useParams<{ folder?: string }>();
  const searchParams = useSearchParams();
  const folder = params.folder ? decodeFolder(params.folder) : "INBOX";
  const q = searchParams.get("q") ?? "";
  // A new folder or search starts the box afresh.
  return <SearchForm key={`${folder}\n${q}`} folder={folder} q={q} className={className} />;
}

function SearchForm({ folder, q, className }: { folder: string; q: string; className: string }) {
  const { base, folders } = useMail();
  const router = useRouter();
  const name = folders.find((f) => f.path === folder)?.name ?? "Inbox";
  const [value, setValue] = useState(q);
  return (
    <form
      role="search"
      className={`relative ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        router.push(listHref(base, folder, { q: value.trim() }));
      }}
    >
      <Icon d={ICON.search} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-400" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={`Search ${name}`}
        aria-label="Search"
        className="h-9 w-full rounded-md border border-transparent bg-white/95 ps-9 pe-8 text-sm text-zinc-900 outline-none placeholder:text-zinc-500 focus:border-zinc-300 focus:bg-white"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setValue("");
            router.push(listHref(base, folder));
          }}
          className="absolute end-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-zinc-500 hover:bg-zinc-100"
        >
          ×
        </button>
      ) : null}
    </form>
  );
}

function initials(email: string) {
  return email.slice(0, 1).toUpperCase();
}

/** The dark band across the top on tablets and computers, as in desktop mail apps. */
export function TopBar() {
  const { email, accounts, otherUnread, setMenuOpen } = useMail();
  const name = accounts.find((a) => a.active)?.name;
  // Unread emails waiting in the other signed-in mailboxes: a dot on the account button.
  const othersUnread = accounts.reduce((sum, a) => sum + (!a.active && typeof otherUnread[a.email] === "number" ? (otherUnread[a.email] as number) : 0), 0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <header className="hidden h-14 shrink-0 items-center gap-3 bg-brand-700 px-3 text-white md:flex">
      <button type="button" aria-label="Folders" onClick={() => setMenuOpen(true)} className="grid size-9 place-items-center rounded-md hover:bg-white/10 lg:hidden">
        <Icon d={ICON.menu} className="size-5" />
      </button>
      <div className="flex w-52 shrink-0 items-center gap-2.5 ps-1" dir="ltr">
        <Image src="/brand/ls-light.png" alt="Luxe Signature" width={482} height={498} className="h-7 w-auto" priority />
        <span className="h-5 w-px bg-white/20" aria-hidden />
        <span className="font-display text-[15px] font-medium tracking-[0.14em] uppercase">Mail</span>
      </div>
      <SearchBox className="mx-auto w-full max-w-xl" />
      <div ref={ref} className="relative ms-auto shrink-0">
        <button
          type="button"
          aria-label={othersUnread ? `Account (${othersUnread} unread in your other accounts)` : "Account"}
          title={othersUnread ? `${othersUnread} unread in your other accounts` : undefined}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="relative grid size-8 shrink-0 place-items-center rounded-full bg-[#f4eff1] text-sm font-semibold text-brand-700 ring-white/30 hover:ring-4"
        >
          {initials(email)}
          {othersUnread ? <span aria-hidden className="absolute -end-0.5 -top-0.5 size-3 rounded-full bg-sky-400 ring-2 ring-brand-700" /> : null}
        </button>
        {open ? (
          <div className="absolute end-0 top-10 z-30 w-72 rounded-lg border border-zinc-200 bg-white p-3 text-zinc-900 shadow-lg">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-zinc-900 text-sm font-semibold text-white">{initials(email)}</span>
              <span className="min-w-0" title={email}>
                {name ? <span className="block truncate text-sm font-medium">{name}</span> : null}
                <span className="block truncate text-sm text-zinc-600">{email}</span>
              </span>
            </div>
            <div className="mt-3 border-t border-zinc-100 pt-2">
              <AccountSwitcher />
            </div>
          </div>
        ) : null}
      </div>
    </header>
  );
}
