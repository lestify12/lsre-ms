"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { emptyFolderAction, messageOpAction, type MessageOp } from "@/actions/webmail";
import { cn } from "@/components/ui";
import type { Folder, MessageSummary } from "@/lib/webmail/mailbox";
import { listKey, useMail } from "../../mail-context";
import { MAIL_REFRESH_EVENT, useCompose } from "../compose/compose-dock";
import { MoveMenu } from "../move-menu";
import { ShortcutHelp } from "../shortcut-help";
import { PullToRefresh, SwipeRow, type SwipeAction } from "./swipe";
import { SearchBox } from "../topbar";
import { decodeFolder, Icon, ICON, ICONS, listHref, messageHref, Notice, shortDate, type ListView } from "../../ui";

/** Quick filters above the list. */
const FILTERS = [
  { id: "", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "flagged", label: "Flagged" },
  { id: "files", label: "Has files" },
] as const;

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

function BulkButton({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="grid size-8 place-items-center rounded-md text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900">
      <Icon d={icon} />
    </button>
  );
}

/** What to say when the mail server turns a change down (the email then shows again in the list). */
function failedText(op: MessageOp, count: number): string {
  const what = count === 1 ? "this email" : `${count} emails`;
  const verb =
    op === "trash" ? "delete" : op === "archive" ? "archive" : op === "junk" ? "move to Junk" : op === "inbox" || op === "move" ? "move" : "update";
  return `Couldn't ${verb} ${what}: the mail server didn't accept it. Please try again.`;
}

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Folder screen: the email list, and the reading pane beside it (on phones, one or the other). */
export function FolderPanes({ children }: { children: ReactNode }) {
  const { base, folders, list, loadList, patchMessages, removeMessages, settleMessages, adjustUnseen, setMenuOpen, refreshFolders } = useMail();
  const params = useParams<{ folder: string; uid?: string }>();
  const searchParams = useSearchParams();
  const compose = useCompose();
  const router = useRouter();
  const folder = decodeFolder(params.folder);
  const openUid = params.uid ? Number(params.uid) : null;
  const q = searchParams.get("q") ?? "";
  const p = Math.max(1, Number(searchParams.get("p")) || 1);
  const sent = searchParams.get("sent") === "1";
  const rawFilter = searchParams.get("filter") ?? "";
  const filter = FILTERS.some((f) => f.id === rawFilter) ? rawFilter : "";
  // Searching every folder: the same list whichever folder's email is open.
  const everywhere = searchParams.get("all") === "1" && Boolean(q || filter);
  const view: ListView = { q, p, filter: filter || undefined, all: everywhere || undefined };
  const listFolder = everywhere ? "INBOX" : folder;
  const listPage = everywhere ? 1 : p;
  const key = listKey(listFolder, q, listPage, filter, everywhere);
  const reload = (quiet = false) => loadList(listFolder, q, listPage, { quiet, filter: filter || undefined, all: everywhere });
  // Highlight the row at once on click, before the email has loaded.
  const [clicked, setClicked] = useState<{ uid: number; from: number | null } | null>(null);
  const selected = clicked && clicked.from === openUid ? clicked.uid : openUid;
  const info = folders.find((f) => f.path === folder);
  const role = info?.role ?? null;
  const showTo = role === "sent" || role === "drafts";
  // Ticked emails (for the selection bar); a new folder, search or page starts with none.
  const [ticked, setTicked] = useState<{ key: string; uids: Set<number> }>({ key: "", uids: new Set() });
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const showNotice = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((t) => (t === text ? null : t)), 5000);
  };

  useEffect(() => {
    void loadList(listFolder, q, listPage, { filter: filter || undefined, all: everywhere });
  }, [loadList, listFolder, q, listPage, filter, everywhere]);

  // New mail: check again every minute while the app is open, and when it comes back to the front.
  useEffect(() => {
    const refresh = () =>
      document.visibilityState === "visible" && void loadList(listFolder, q, listPage, { quiet: true, filter: filter || undefined, all: everywhere });
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    window.addEventListener(MAIL_REFRESH_EVENT, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(MAIL_REFRESH_EVENT, refresh);
    };
  }, [loadList, listFolder, q, listPage, filter, everywhere]);

  function open(m: MessageSummary) {
    setClicked({ uid: m.uid, from: openUid });
    // Opening an email marks it read.
    if (!m.seen) {
      patchMessages([m.uid], { seen: true });
      adjustUnseen(m.folder ?? folder, -1);
    }
  }

  const hasArchive = folders.some((f) => f.role === "archive");

  /** Any button on one or more emails: shows the change at once, then asks the mail server. */
  async function act(uids: number[], op: MessageOp, target?: Folder) {
    // A list across folders holds emails from many folders: change them from the email itself, not from here.
    if (!uids.length || everywhere) return;
    const list = messages.filter((m) => uids.includes(m.uid));
    const unseen = list.filter((m) => !m.seen).length;
    const leaves = op === "trash" || op === "junk" || op === "inbox" || op === "archive" || op === "move";
    if (op === "trash" && role === "trash" && !window.confirm(uids.length === 1 ? "Delete this email forever?" : `Delete ${uids.length} emails forever?`)) return;
    if (leaves) {
      removeMessages(uids, folder);
      if (unseen) adjustUnseen(folder, -unseen);
      if (openUid && uids.includes(openUid)) router.push(listHref(base, folder, view));
    } else if (op === "read" || op === "unread") {
      const changing = list.filter((m) => m.seen !== (op === "read")).length;
      patchMessages(uids, { seen: op === "read" });
      adjustUnseen(folder, op === "read" ? -changing : changing);
    } else if (op === "flag" || op === "unflag") {
      patchMessages(uids, { flagged: op === "flag" });
    }
    setTicked({ key, uids: new Set() });
    const res = await messageOpAction(folder, uids, op, target?.path).catch(() => ({ ok: false as const, error: "failed" as const }));
    settleMessages(uids, folder);
    if (!res.ok && res.error === "expired") return router.replace(`${base}/login?error=expired`);
    if (!res.ok) showNotice(failedText(op, uids.length));
    if (!res.ok || leaves) {
      void reload(true);
      if (leaves) void refreshFolders();
    }
  }

  async function emptyIt() {
    if (!window.confirm(`Delete every email in ${info?.name ?? "this folder"} forever?`)) return;
    setBusy(true);
    const res = await emptyFolderAction(folder);
    setBusy(false);
    if (!res.ok && res.error === "expired") return router.replace(`${base}/login?error=expired`);
    if (openUid) router.push(listHref(base, folder));
    void reload(true);
    void refreshFolders();
  }

  const current = list.key === key ? list : { status: "loading" as const, data: null };
  const messages = current.data?.messages ?? [];
  const checked = ticked.key === key ? ticked.uids : new Set<number>();
  const tick = (uid: number) =>
    setTicked(() => {
      const next = new Set(checked);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return { key, uids: next };
    });
  const allTicked = messages.length > 0 && messages.every((m) => checked.has(m.uid));
  const canArchive = hasArchive && role !== "archive" && role !== "drafts";
  const swipeLeft = (m: MessageSummary): SwipeAction => ({
    label: role === "trash" ? "Delete forever" : "Delete",
    icon: ICON.trash,
    tone: "red",
    run: () => void act([m.uid], "trash"),
  });
  const swipeRight = (m: MessageSummary): SwipeAction =>
    canArchive
      ? { label: "Archive", icon: ICONS.archive, tone: "dark", run: () => void act([m.uid], "archive") }
      : { label: m.seen ? "Unread" : "Read", icon: ICON.unread, tone: "dark", run: () => void act([m.uid], m.seen ? "unread" : "read") };
  const hrefOf = (m: MessageSummary) => {
    const where = m.folder ?? folder;
    const draft = folders.find((f) => f.path === where)?.role === "drafts";
    return draft ? `${base}/compose?draft=${m.uid}` : messageHref(base, where, m.uid, view);
  };

  // Keyboard shortcuts (not while typing).
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    keys.current = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      const index = messages.findIndex((m) => m.uid === openUid);
      const here = index >= 0 ? messages[index] : null;
      const targets = checked.size ? [...checked] : here ? [here.uid] : [];
      const go = (m: MessageSummary | undefined) => {
        if (!m) return;
        open(m);
        router.push(hrefOf(m));
      };
      const reply = (mode: string) => here && role !== "drafts" && compose.open(`?mode=${mode}&f=${encodeURIComponent(folder)}&u=${here.uid}`);
      const handled = (() => {
        switch (e.key) {
          case "j":
          case "ArrowDown":
            return go(messages[index + 1] ?? (index < 0 ? messages[0] : undefined)), true;
          case "k":
          case "ArrowUp":
            return go(messages[index - 1]), true;
          case "x":
            return here ? (tick(here.uid), true) : false;
          case "#":
          case "Delete":
            return void act(targets, "trash"), true;
          case "e":
            return hasArchive && role !== "archive" ? (void act(targets, "archive"), true) : false;
          case "u":
          case "U": {
            const t = messages.filter((m) => targets.includes(m.uid));
            return void act(targets, t.some((m) => !m.seen) ? "read" : "unread"), true;
          }
          case "s": {
            const t = messages.filter((m) => targets.includes(m.uid));
            return void act(targets, t.some((m) => !m.flagged) ? "flag" : "unflag"), true;
          }
          case "r":
            return reply("reply"), true;
          case "a":
            return reply("all"), true;
          case "f":
            return reply("forward"), true;
          case "c":
            return compose.open(""), true;
          case "/": {
            const box = Array.from(document.querySelectorAll<HTMLInputElement>('form[role="search"] input')).find((i) => i.offsetParent !== null);
            box?.focus();
            return true;
          }
          case "?":
            return setHelp(true), true;
          case "Escape":
            if (checked.size) return setTicked({ key, uids: new Set() }), true;
            if (openUid) return router.push(listHref(base, folder, view)), true;
            return false;
          default:
            return false;
        }
      })();
      if (handled) e.preventDefault();
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
        {/* List header, or the selection bar while emails are ticked */}
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-zinc-200 ps-4 pe-3">
          <button
            type="button"
            disabled={everywhere}
            role="checkbox"
            aria-checked={allTicked ? "true" : checked.size ? "mixed" : "false"}
            aria-label="Select all"
            title="Select all"
            onClick={() => setTicked({ key, uids: allTicked ? new Set() : new Set(messages.map((m) => m.uid)) })}
            className="me-2 grid size-9 shrink-0 place-items-center rounded-full hover:bg-zinc-100 disabled:invisible"
          >
            <span className={cn("grid size-4 place-items-center rounded border", allTicked || checked.size ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-400")}>
              {allTicked ? <Icon d={ICON.check} className="size-3" /> : checked.size ? <span className="h-0.5 w-2 bg-white" /> : null}
            </span>
          </button>
          {checked.size ? (
            <>
              <span className="me-1 text-sm font-medium tabular-nums">{checked.size}</span>
              <BulkButton label={role === "trash" ? "Delete forever" : "Delete"} icon={ICON.trash} onClick={() => void act([...checked], "trash")} />
              {role === "junk" ? (
                <BulkButton label="Not junk" icon={ICON.inbox} onClick={() => void act([...checked], "inbox")} />
              ) : role !== "sent" && role !== "drafts" ? (
                <BulkButton label="Junk" icon={ICON.junk} onClick={() => void act([...checked], "junk")} />
              ) : null}
              {hasArchive && role !== "archive" && role !== "drafts" ? (
                <BulkButton label="Archive" icon={ICONS.archive} onClick={() => void act([...checked], "archive")} />
              ) : null}
              <BulkButton
                label={messages.some((m) => checked.has(m.uid) && !m.seen) ? "Mark as read" : "Mark as unread"}
                icon={ICON.unread}
                onClick={() => void act([...checked], messages.some((m) => checked.has(m.uid) && !m.seen) ? "read" : "unread")}
              />
              <BulkButton
                label={messages.some((m) => checked.has(m.uid) && !m.flagged) ? "Flag" : "Remove flag"}
                icon={ICON.flag}
                onClick={() => void act([...checked], messages.some((m) => checked.has(m.uid) && !m.flagged) ? "flag" : "unflag")}
              />
              {role !== "drafts" ? <MoveMenu compact current={folder} onMove={(f) => void act([...checked], "move", f)} /> : null}
              <button type="button" onClick={() => setTicked({ key, uids: new Set() })} className="ms-auto text-xs text-zinc-600 hover:text-zinc-900">
                Cancel
              </button>
            </>
          ) : (
            <>
              <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">
                {q ? `Results for “${q}”` : everywhere ? "All folders" : info?.name ?? "Mail"}
                {current.data && current.data.total ? <span className="ms-2 font-normal text-zinc-500">{current.data.total}</span> : null}
              </h1>
              {q || filter ? (
                <Link href={listHref(base, folder)} className="text-xs text-zinc-600 underline hover:text-zinc-900">
                  Clear
                </Link>
              ) : null}
              {(role === "trash" || role === "junk") && !q && current.data?.total ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void emptyIt()}
                  className="h-7 rounded-md border border-zinc-300 px-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                >
                  {busy ? "Emptying…" : `Empty ${role === "trash" ? "Trash" : "Junk"}`}
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Check for new email"
                title="Check for new email"
                onClick={() => void reload(true)}
                className="grid size-8 place-items-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <Icon d={ICON.refresh} />
              </button>
            </>
          )}
        </div>

        {/* Quick filters, and (while searching or filtering) whether to look in every folder */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-2 border-b border-zinc-200 px-4 py-2">
          {FILTERS.map((f) => (
            <Link
              key={f.id || "all"}
              href={listHref(base, folder, { q, filter: f.id || undefined, all: (q || f.id) && everywhere ? true : undefined })}
              aria-current={filter === f.id ? "true" : undefined}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium",
                filter === f.id ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 text-zinc-700 hover:bg-zinc-100",
              )}
            >
              {f.label}
            </Link>
          ))}
          {q || filter ? (
            <Link
              href={listHref(base, folder, { q, filter: filter || undefined, all: everywhere ? undefined : true })}
              role="switch"
              aria-checked={everywhere}
              className="ms-auto flex shrink-0 items-center gap-1.5 text-xs text-zinc-700 hover:text-zinc-950"
            >
              <span className={cn("relative h-4 w-7 rounded-full transition-colors", everywhere ? "bg-zinc-900" : "bg-zinc-300")}>
                <span className={cn("absolute top-0.5 size-3 rounded-full bg-white shadow transition-[left]", everywhere ? "left-3.5" : "left-0.5")} />
              </span>
              All folders
            </Link>
          ) : null}
        </div>

        <PullToRefresh onRefresh={() => reload(true)} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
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
              <button type="button" onClick={() => void reload()} className="mt-3 text-sm font-medium underline">
                Try again
              </button>
            </div>
          ) : messages.length === 0 ? (
            <div className="px-6 py-16 text-center text-sm text-zinc-500">
              {q || filter ? "Nothing matches." : "No emails here."}
              {(q || filter) && !everywhere ? (
                <Link href={listHref(base, folder, { q, filter: filter || undefined, all: true })} className="mt-2 block font-medium text-zinc-900 underline">
                  Search all folders
                </Link>
              ) : null}
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.label}>
                <div className="sticky top-0 z-[1] bg-white/95 px-4 pt-3 pb-1 text-xs font-semibold text-zinc-500 backdrop-blur">{g.label}</div>
                <ul>
                  {g.items.map((m) => {
                    const who = showTo ? (m.to[0] ? m.to[0].name || m.to[0].address : "(no recipient)") : m.from?.name || m.from?.address || "(unknown sender)";
                    const isSel = selected === m.uid && (!m.folder || m.folder === folder);
                    const isTicked = checked.has(m.uid);
                    const inFolder = m.folder ? folders.find((f) => f.path === m.folder) : null;
                    return (
                      <SwipeRow key={`${m.folder ?? ""}:${m.uid}`} left={everywhere ? undefined : swipeLeft(m)} right={everywhere ? undefined : swipeRight(m)}>
                        <Link
                          href={hrefOf(m)}
                          prefetch={false}
                          onClick={() => open(m)}
                          aria-current={isSel ? "true" : undefined}
                          className={cn(
                            "flex gap-3 border-s-[3px] py-2.5 ps-[13px] pe-4",
                            isSel ? "border-zinc-900 bg-zinc-100" : isTicked ? "border-transparent bg-zinc-100/70" : "border-transparent hover:bg-zinc-50",
                          )}
                        >
                          {/* Space for the avatar / tick box drawn over it */}
                          <span aria-hidden className="size-9 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-2">
                              <span className={cn("min-w-0 flex-1 truncate text-sm", m.seen ? "text-zinc-800" : "font-semibold text-zinc-950")}>
                                {showTo ? `To: ${who}` : who}
                              </span>
                              <span className={cn("shrink-0 text-xs tabular-nums", !everywhere && "md:group-hover:invisible", m.seen ? "text-zinc-500" : "font-semibold text-zinc-900")}>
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
                            {m.preview ? <span className="mt-0.5 block truncate text-xs text-zinc-500">{m.preview}</span> : null}
                            {inFolder ? (
                              <span className="mt-1 inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-600">
                                <Icon d={ICONS[inFolder.role ?? "other"]} className="size-3" />
                                {inFolder.name}
                              </span>
                            ) : null}
                            {!m.seen ? <span className="sr-only">Unread</span> : null}
                          </span>
                        </Link>
                        {/* Avatar; a tick box on hover or while emails are ticked */}
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isTicked}
                          aria-label={`Select ${m.subject || "email"}`}
                          onClick={() => tick(m.uid)}
                          disabled={everywhere}
                          className="absolute start-4 top-3 grid size-9 place-items-center rounded-full disabled:pointer-events-none"
                        >
                          <span
                            className={cn(
                              "grid size-9 place-items-center rounded-full text-xs font-semibold",
                              checked.size || isTicked ? "hidden" : !everywhere && "group-hover:hidden",
                              m.seen ? (isSel ? "bg-white text-zinc-600 ring-1 ring-zinc-200" : "bg-zinc-100 text-zinc-600") : "bg-zinc-900 text-white",
                            )}
                          >
                            {initials(who)}
                          </span>
                          <span
                            className={cn(
                              "size-5 place-items-center rounded border-2",
                              checked.size || isTicked ? "grid" : everywhere ? "hidden" : "hidden group-hover:grid",
                              isTicked ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-400 bg-white",
                            )}
                          >
                            {isTicked ? <Icon d={ICON.check} className="size-3.5" /> : null}
                          </span>
                        </button>
                        {/* Quick actions on hover (computers) */}
                        <div className={cn("absolute end-2 top-1.5 hidden items-center gap-0.5 rounded-md border border-zinc-200 bg-white p-0.5 shadow-sm", !checked.size && !everywhere && "md:group-hover:flex")}>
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
                              onClick={() => void act([m.uid], a.op)}
                              className="grid size-7 place-items-center rounded text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                            >
                              <Icon d={a.icon} className="size-3.5" />
                            </button>
                          ))}
                        </div>
                      </SwipeRow>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
          {everywhere && current.data && current.data.total > messages.length ? (
            <p className="px-4 py-4 text-center text-xs text-zinc-500">
              Showing the newest {messages.length} of {current.data.total}. Add more words to narrow it down.
            </p>
          ) : null}
        </PullToRefresh>

        {current.data && current.data.pages > 1 && !everywhere ? (
          <div className="flex h-11 shrink-0 items-center justify-between border-t border-zinc-200 px-3 text-xs">
            {current.data.page > 1 ? (
              <Link href={listHref(base, folder, { ...view, p: current.data.page - 1 })} className="rounded-md px-2 py-1.5 hover:bg-zinc-100">
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-zinc-500">
              Page {current.data.page} of {current.data.pages}
            </span>
            {current.data.page < current.data.pages ? (
              <Link href={listHref(base, folder, { ...view, p: current.data.page + 1 })} className="rounded-md px-2 py-1.5 hover:bg-zinc-100">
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
          style={{ marginBottom: "calc(env(safe-area-inset-bottom) + var(--compose-bars, 0px))" }}
        >
          <Icon d={ICON.compose} className="size-5" />
        </Link>
      </section>

      <div className={cn("min-h-0 min-w-0 flex-1 overflow-y-auto bg-white", openUid ? "block" : "hidden md:block")}>{children}</div>
      {help ? <ShortcutHelp onClose={() => setHelp(false)} /> : null}
      {notice ? (
        <div role="alert" className="fixed bottom-4 start-4 z-[60] max-w-[calc(100vw-2rem)] rounded-lg bg-zinc-900 px-4 py-2.5 text-sm text-white shadow-lg motion-safe:animate-rise-in">
          {notice}
        </div>
      ) : null}
    </>
  );
}
