import Link from "next/link";
import type { ReactNode } from "react";
import { mailLogoutAction } from "@/actions/webmail";
import { cn } from "@/components/ui";
import type { Folder, FolderRole } from "@/lib/webmail/mailbox";

/** Shared pieces of the webmail pages (server components). */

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

export function folderHref(base: string, path: string, extra: Record<string, string | number | undefined> = {}) {
  const params = new URLSearchParams();
  if (path !== "INBOX") params.set("f", path);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== "") params.set(k, String(v));
  const q = params.toString();
  return `${base}/${q ? `?${q}` : ""}`;
}

const ICONS: Record<Exclude<FolderRole, null> | "other", string> = {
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
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  menu: "M4 6h16M4 12h16M4 18h16",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  signOut: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10",
};

export function FolderNav({ base, folders, current }: { base: string; folders: Folder[]; current?: string }) {
  return (
    <nav aria-label="Folders" className="space-y-0.5">
      {folders.map((f) => {
        const active = f.path === current;
        return (
          <Link
            key={f.path}
            href={folderHref(base, f.path)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm",
              active ? "bg-zinc-100 font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900",
            )}
          >
            <Icon d={ICONS[f.role ?? "other"]} />
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            {f.unseen > 0 && f.role !== "sent" && f.role !== "trash" ? (
              <span className="text-xs font-semibold tabular-nums text-zinc-900">{f.unseen}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Page frame: folder sidebar on wide screens, a top bar with a folder menu on phones. */
export function MailShell({
  base,
  email,
  folders,
  current,
  title,
  children,
}: {
  base: string;
  email: string;
  folders: Folder[];
  current?: string;
  title: string;
  children: ReactNode;
}) {
  const composeHref = `${base}/compose`;
  return (
    <div className="flex h-full min-h-dvh">
      <aside className="hidden w-60 shrink-0 flex-col border-e border-zinc-200 bg-zinc-50/60 p-3 md:flex">
        <div className="px-2.5 pt-1 pb-4">
          <div className="text-base font-semibold">Mail</div>
          <div className="truncate text-xs text-zinc-500" title={email}>
            {email}
          </div>
        </div>
        <Link href={composeHref} className="mb-4 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-zinc-900 text-sm font-medium text-white shadow-sm hover:bg-black">
          <Icon d={ICON.compose} /> New email
        </Link>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <FolderNav base={base} folders={folders} current={current} />
        </div>
        <form action={mailLogoutAction} className="pt-3">
          <button className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900">
            <Icon d={ICON.signOut} /> Sign out
          </button>
        </form>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone top bar */}
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-zinc-200 bg-white/95 px-3 backdrop-blur md:hidden" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <details className="group relative">
            <summary aria-label="Folders" className="grid size-10 cursor-pointer list-none place-items-center rounded-lg hover:bg-zinc-100 [&::-webkit-details-marker]:hidden">
              <Icon d={ICON.menu} className="size-5" />
            </summary>
            <div className="absolute start-0 top-12 z-20 w-64 rounded-xl border border-zinc-200 bg-white p-2 shadow-lg">
              <div className="truncate px-2.5 pt-1 pb-2 text-xs text-zinc-500">{email}</div>
              <FolderNav base={base} folders={folders} current={current} />
              <form action={mailLogoutAction} className="mt-1 border-t border-zinc-100 pt-1">
                <button className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-zinc-600 hover:bg-zinc-100">
                  <Icon d={ICON.signOut} /> Sign out
                </button>
              </form>
            </div>
          </details>
          <div className="min-w-0 flex-1 truncate text-base font-semibold">{title}</div>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
        <Link
          href={composeHref}
          aria-label="New email"
          className="fixed end-4 bottom-4 grid size-14 place-items-center rounded-full bg-zinc-900 text-white shadow-lg md:hidden"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <Icon d={ICON.compose} className="size-5" />
        </Link>
      </div>
    </div>
  );
}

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
