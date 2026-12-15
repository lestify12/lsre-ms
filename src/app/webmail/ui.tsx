import type { ReactNode } from "react";
import { cn } from "@/components/ui";
import type { FolderRole } from "@/lib/webmail/mailbox";

/** Shared pieces of the webmail pages (used by server and client components). */

const TZ = "Asia/Dubai";

export function shortDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: TZ });
  if (day(d) === day(now)) return d.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const sameYear = d.toLocaleDateString("en-GB", { timeZone: TZ, year: "numeric" }) === now.toLocaleDateString("en-GB", { timeZone: TZ, year: "numeric" });
  return d.toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export function longDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const ICONS: Record<Exclude<FolderRole, null> | "other", string> = {
  inbox: "M3 13h4l2 3h6l2-3h4M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z",
  sent: "M4 12 20 4l-6 16-3-7z",
  drafts: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  junk: "M12 3 3 19h18zM12 10v4M12 17h.01",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  archive: "M3 5h18v4H3zM5 9v10h14V9M10 13h4",
  other: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
};

export function Icon({ d, className }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={cn("size-4 shrink-0", className)}>
      <path d={d} />
    </svg>
  );
}

export const ICON = {
  compose: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  back: "M15 18l-6-6 6-6",
  reply: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v3",
  replyAll: "M7 14 2 9l5-5M12 14 7 9l5-5M7 9h7a6 6 0 0 1 6 6v3",
  forward: "M15 14l5-5-5-5M20 9H10a6 6 0 0 0-6 6v3",
  trash: ICONS.trash,
  junk: ICONS.junk,
  inbox: ICONS.inbox,
  unread: "M4 6h16v12H4zM4 7l8 6 8-6",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
  clip: "M21 11.5 12.5 20a5 5 0 0 1-7-7L14 4.5a3.3 3.3 0 0 1 4.7 4.7L10.2 17.7a1.7 1.7 0 0 1-2.4-2.4L15.5 7.6",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  flag: "M5 21V4h11l-2 4 2 4H5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  menu: "M4 6h16M4 12h16M4 18h16",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  signOut: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10",
  move: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM11 13h6M14 10l3 3-3 3",
  plus: "M12 5v14M5 12h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  check: "M5 12l5 5L20 7",
  print: "M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
};

export function Notice({ tone = "gray", children }: { tone?: "gray" | "green" | "red"; children: ReactNode }) {
  return (
    <div
      role={tone === "red" ? "alert" : "status"}
      className={cn(
        "rounded-lg px-3 py-2 text-sm",
        tone === "green" && "bg-emerald-50 text-emerald-800",
        tone === "red" && "bg-rose-50 text-rose-800",
        tone === "gray" && "bg-zinc-100 text-zinc-700",
      )}
    >
      {children}
    </div>
  );
}

/** Addresses inside the mail app. `base` is "" on email.<domain> and "/webmail" elsewhere. */
/** What a list shows: search words, page, a filter (unread, flagged, files), and whether it searches every folder. */
export type ListView = { q?: string; p?: number; filter?: string; all?: boolean };

export function listHref(base: string, folder: string, opts: ListView = {}) {
  const qs = new URLSearchParams();
  if (opts.q) qs.set("q", opts.q);
  if (opts.filter) qs.set("filter", opts.filter);
  if (opts.all) qs.set("all", "1");
  if (opts.p && opts.p > 1) qs.set("p", String(opts.p));
  const s = qs.toString();
  return `${base}/${encodeURIComponent(folder)}${s ? `?${s}` : ""}`;
}

export function messageHref(base: string, folder: string, uid: number, opts: ListView = {}) {
  const list = listHref(base, folder, opts);
  const [path, query] = list.split("?");
  return `${path}/${uid}${query ? `?${query}` : ""}`;
}

export function decodeFolder(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return param;
  }
}
