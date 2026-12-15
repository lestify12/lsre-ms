"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { messageOpAction, type MessageOp } from "@/actions/webmail";
import { cn } from "@/components/ui";
import type { MessageSummary } from "@/lib/webmail/mailbox";
import { listKey, useMail } from "../../mail-context";
import { SearchBox } from "../topbar";
import { decodeFolder, Icon, ICON, listHref, messageHref, Notice, shortDate } from "../../ui";

const TZ = "Asia/Dubai";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

/** Outlook-style groups: Today, Yesterday, this week's days, Last week, then months. */
function groupOf(iso: string | null): string {
  if (!iso) return "Older";
  const d = new Date(iso);
  const now = new Date();
  const days = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(d))) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const weekday = (x: Date) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(x.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" }));
  if (days < 7 && days <= weekday(now)) return d.toLocaleDateString("en-GB", { timeZone: TZ, weekday: "long" });
  if (days < 14) return "Last week";
  const sameYear = d.toLocaleDateString("en-GB", { timeZone: TZ, year: "numeric" }) === now.toLocaleDateString("en-GB", { timeZone: TZ, year: "numeric" });
  return d.toLocaleDateString("en-GB", { timeZone: TZ, month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Folder screen: the email list, and the reading pane beside it (on phones, one or the other). */
export function FolderPanes({ children }: { children: ReactNode }) {
  const { base, folders, list, loadList, patchMessage, removeMessage, adjustUnseen, setMenuOpen } = useMail();
  const params = useParams<{ folder: string; uid?: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const folder = decodeFolder(params.folder);
  const openUid = params.uid ? Number(params.uid) : null;
  const q = searchParams.get("q") ?? "";
  const p = Math.max(1, Number(searchParams.get("p")) || 1);
  const sent = searchParams.get("sent") === "1";
  const key = listKey(folder, q, p);
  // Highlight the row at once on click, before the email has loaded.
  const [clicked, setClicked] = useState<{ uid: number; from: number | null } | null>(null);
  const selected = clicked && clicked.from === openUid ? clicked.uid : openUid;
  const info = folders.find((f) => f.path === folder);
  const role = info?.role ?? null;
  const showTo = role === "sent" || role === "drafts";

  useEffect(() => {
    void loadList(folder, q, p);
  }, [folder, q, p, loadList]);

  // New mail: check again every minute while the app is open, and when it comes back to the front.
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && void loadList(folder, q, p, { quiet: true });
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [folder, q, p, loadList]);

  function open(m: MessageSummary) {
    setClicked({ uid: m.uid, from: openUid });
    // Opening an email marks it read.
    if (!m.seen) {
      patchMessage(m.uid, { seen: true });
      adjustUnseen(folder, -1);
    }
  }

  async function quick(msg: MessageSummary, op: MessageOp) {
    if (op === "trash" || op === "junk") {
      removeMessage(msg.uid);
      if (!msg.seen) adjustUnseen(folder, -1);
      if (openUid === msg.uid) router.push(listHref(base, folder, { q, p }));
    } else if (op === "read" || op === "unread") {
      patchMessage(msg.uid, { seen: op === "read" });
      adjustUnseen(folder, op === "read" ? -1 : 1);
    } else if (op === "flag" || op === "unflag") {
      patchMessage(msg.uid, { flagged: op === "flag" });
    }
    const res = await messageOpAction(folder, msg.uid, op);
    if (!res.ok && res.error === "expired") router.replace(`${base}/login?error=expired`);
    if (!res.ok || op === "trash" || op === "junk") void loadList(folder, q, p, { quiet: true });
  }

  const current = list.key === key ? list : { status: "loading" as const, data: null };
  const messages = current.data?.messages ?? [];
  const groups: { label: string; items: MessageSummary[] }[] = [];
  for (const m of messages) {
    const label = q ? "Results" : groupOf(m.date);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(m);
    else groups.push({ label, items: [m] });
  }

  return (
    <>
      <section
        aria-label={info?.name ?? "Emails"}
        className={cn("min-h-0 w-full flex-col border-e border-zinc-200 bg-white md:w-80 md:shrink-0 xl:w-96", openUid ? "hidden md:flex" : "flex")}
      >
        {/* Phone header */}
        <div className="border-b border-zinc-200 px-3 pb-2 md:hidden" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
          <div className="flex h-11 items-center gap-2">
            <button type="button" aria-label="Folders" onClick={() => setMenuOpen(true)} className="grid size-10 place-items-center rounded-lg hover:bg-zinc-100">
              <Icon d={ICON.menu} className="size-5" />
            </button>
            <div className="min-w-0 flex-1 truncate text-lg font-semibold">{info?.name ?? "Mail"}</div>
          </div>
          <SearchBox className="[&_input]:border-zinc-200 [&_input]:bg-zinc-100" />
        </div>
        {/* List header */}
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-zinc-200 px-4">
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">
            {q ? `Results for “${q}”` : info?.name ?? "Mail"}
            {current.data && current.data.total ? <span className="ms-2 font-normal text-zinc-500">{current.data.total}</span> : null}
          </h1>
          {q ? (
            <Link href={listHref(base, folder)} className="text-xs text-zinc-600 underline hover:text-zinc-900">
              Clear
            </Link>
          ) : null}
          <button
            type="button"
            aria-label="Check for new email"
            title="Check for new email"
            onClick={() => void loadList(folder, q, p, { quiet: true })}
            className="grid size-8 place-items-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Icon d={ICON.refresh} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {sent ? (
            <div className="p-3">
              <Notice tone="green">Your email was sent.</Notice>
            </div>
          ) : null}
          {current.status === "loading" ? (
            <div className="space-y-px">
              {Array.from({ length: 9 }, (_, i) => (
                <div key={i} className="flex gap-3 px-4 py-3">
                  <div className="size-9 shrink-0 animate-pulse rounded-full bg-zinc-100" />
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="h-3 w-1/2 animate-pulse rounded bg-zinc-100" />
                    <div className="h-3 w-4/5 animate-pulse rounded bg-zinc-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : current.status === "error" ? (
            <div className="p-4">
              <Notice tone="red">The mail server didn&apos;t answer.</Notice>
              <button type="button" onClick={() => void loadList(folder, q, p)} className="mt-3 text-sm font-medium underline">
                Try again
              </button>
            </div>
          ) : messages.length === 0 ? (
            <div className="px-6 py-16 text-center text-sm text-zinc-500">{q ? "Nothing matches your search." : "No emails here."}</div>
          ) : (
            groups.map((g) => (
              <div key={g.label}>
                <div className="sticky top-0 z-[1] bg-white/95 px-4 pt-3 pb-1 text-xs font-semibold text-zinc-500 backdrop-blur">{g.label}</div>
                <ul>
                  {g.items.map((m) => {
                    const who = showTo ? (m.to[0] ? m.to[0].name || m.to[0].address : "(no recipient)") : m.from?.name || m.from?.address || "(unknown sender)";
                    const isSel = selected === m.uid;
                    return (
                      <li key={m.uid} className="group relative">
                        <Link
                          href={messageHref(base, folder, m.uid, { q, p })}
                          prefetch={false}
                          onClick={() => open(m)}
                          aria-current={isSel ? "true" : undefined}
                          className={cn(
                            "flex gap-3 border-s-[3px] py-2.5 ps-[13px] pe-4",
                            isSel ? "border-zinc-900 bg-zinc-100" : "border-transparent hover:bg-zinc-50",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "mt-0.5 grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold",
                              m.seen ? "bg-zinc-100 text-zinc-600" : "bg-zinc-900 text-white",
                            )}
                          >
                            {initials(who)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-2">
                              <span className={cn("min-w-0 flex-1 truncate text-sm", m.seen ? "text-zinc-800" : "font-semibold text-zinc-950")}>
                                {showTo ? `To: ${who}` : who}
                              </span>
                              <span className={cn("shrink-0 text-xs tabular-nums group-hover:invisible", m.seen ? "text-zinc-500" : "font-semibold text-zinc-900")}>
                                {shortDate(m.date)}
                              </span>
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5">
                              <span className={cn("min-w-0 flex-1 truncate text-[13px]", m.seen ? "text-zinc-600" : "font-semibold text-zinc-900")}>
                                {m.subject || "(no subject)"}
                              </span>
                              {m.answered ? <Icon d={ICON.reply} className="size-3.5 text-zinc-400" /> : null}
                              {m.hasAttachments ? <Icon d={ICON.clip} className="size-3.5 text-zinc-400" /> : null}
                              {m.flagged ? <Icon d={ICON.flag} className="size-3.5 fill-zinc-900 text-zinc-900" /> : null}
                            </span>
                            {!m.seen ? <span className="sr-only">Unread</span> : null}
                          </span>
                        </Link>
                        {/* Quick actions on hover (computers) */}
                        <div className="absolute end-2 top-1.5 hidden items-center gap-0.5 rounded-md border border-zinc-200 bg-white p-0.5 shadow-sm md:group-hover:flex">
                          {[
                            { op: "trash" as const, label: role === "trash" ? "Delete forever" : "Delete", icon: ICON.trash },
                            { op: m.seen ? ("unread" as const) : ("read" as const), label: m.seen ? "Mark as unread" : "Mark as read", icon: ICON.unread },
                            { op: m.flagged ? ("unflag" as const) : ("flag" as const), label: m.flagged ? "Remove flag" : "Flag", icon: ICON.flag },
                          ].map((a) => (
                            <button
                              key={a.op}
                              type="button"
                              title={a.label}
                              aria-label={a.label}
                              onClick={() => void quick(m, a.op)}
                              className="grid size-7 place-items-center rounded text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                            >
                              <Icon d={a.icon} className="size-3.5" />
                            </button>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>

        {current.data && current.data.pages > 1 ? (
          <div className="flex h-11 shrink-0 items-center justify-between border-t border-zinc-200 px-3 text-xs">
            {current.data.page > 1 ? (
              <Link href={listHref(base, folder, { q, p: current.data.page - 1 })} className="rounded-md px-2 py-1.5 hover:bg-zinc-100">
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-zinc-500">
              Page {current.data.page} of {current.data.pages}
            </span>
            {current.data.page < current.data.pages ? (
              <Link href={listHref(base, folder, { q, p: current.data.page + 1 })} className="rounded-md px-2 py-1.5 hover:bg-zinc-100">
                Older →
              </Link>
            ) : (
              <span />
            )}
          </div>
        ) : null}

        {/* Phone: new email */}
        <Link
          href={`${base}/compose`}
          aria-label="New email"
          className="fixed end-4 bottom-4 z-10 grid size-14 place-items-center rounded-2xl bg-zinc-900 text-white shadow-lg md:hidden"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <Icon d={ICON.compose} className="size-5" />
        </Link>
      </section>

      <div className={cn("min-h-0 min-w-0 flex-1 overflow-y-auto bg-white", openUid ? "block" : "hidden md:block")}>{children}</div>
    </>
  );
}
