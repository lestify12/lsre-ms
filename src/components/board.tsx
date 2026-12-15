import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { cn } from "./ui";

/** Colour accents for board columns, in column order. */
export const COLUMN_ACCENTS = [
  { top: "border-t-zinc-400", dot: "bg-zinc-500" },
  { top: "border-t-violet-400", dot: "bg-violet-500" },
  { top: "border-t-amber-400", dot: "bg-amber-500" },
  { top: "border-t-sky-400", dot: "bg-sky-500" },
  { top: "border-t-rose-400", dot: "bg-rose-500" },
  { top: "border-t-emerald-400", dot: "bg-emerald-500" },
] as const;

/** Horizontally scrolling row of board columns that bleeds to the page edges. */
export function Board({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="flex min-w-max items-start gap-3">{children}</div>
    </div>
  );
}

export function BoardColumn({
  title,
  count,
  accent,
  empty,
  children,
}: {
  title: string;
  count: string;
  accent: (typeof COLUMN_ACCENTS)[number];
  empty: string;
  children: ReactNode[];
}) {
  return (
    <section aria-label={title} className={cn("w-80 shrink-0 rounded-2xl border border-t-2 border-zinc-200 bg-zinc-50 p-2", accent.top)}>
      <h2 className="flex items-center gap-2 px-2 pt-1 pb-2.5 text-sm font-semibold text-zinc-900">
        <span className={cn("size-2 rounded-full", accent.dot)} aria-hidden />
        {title}
        <span className="font-normal text-zinc-400 tabular-nums">{count}</span>
      </h2>
      <div className="space-y-2">
        {children.length === 0 ? <p className="rounded-xl border border-dashed border-zinc-200 py-6 text-center text-xs text-zinc-400">{empty}</p> : children}
      </div>
    </section>
  );
}

/** Segmented control made of links, e.g. Open / Closed or Board / List. */
export function Segmented({ items, label }: { items: { href: string; label: string; active: boolean; icon?: IconName }[]; label?: string }) {
  return (
    <nav aria-label={label} className="flex gap-0.5 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-md px-3 font-medium whitespace-nowrap",
            item.active ? "bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200" : "text-zinc-500 hover:text-zinc-900",
          )}
        >
          {item.icon ? <Icon name={item.icon} className="size-4" /> : null}
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function MetaRow({ icon, label, value }: { icon: IconName; label: string; value: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <Icon name={icon} className="size-3.5 shrink-0 text-zinc-400" />
      <span className="text-zinc-500">{label}</span>
      <span className="ms-auto min-w-0 truncate text-end text-zinc-800">{value}</span>
    </div>
  );
}

/** Search box with a leading icon, for toolbars. */
export function SearchInput({ name = "q", defaultValue, placeholder, label }: { name?: string; defaultValue?: string; placeholder: string; label: string }) {
  return (
    <div className="relative">
      <Icon name="search" className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
      <input
        name={name}
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        aria-label={label}
        className="h-9 w-72 max-w-full rounded-lg border border-zinc-200 bg-white ps-8 pe-3 text-sm placeholder:text-zinc-400"
      />
    </div>
  );
}

export function monthDelta(change: number | null, texts: { vsLastMonth: (pct: number) => string; noLastMonth: string }) {
  if (change === null) return { text: texts.noLastMonth, direction: "flat" as const };
  return {
    text: texts.vsLastMonth(Math.abs(change)),
    direction: change > 0 ? ("up" as const) : change < 0 ? ("down" as const) : ("flat" as const),
  };
}
