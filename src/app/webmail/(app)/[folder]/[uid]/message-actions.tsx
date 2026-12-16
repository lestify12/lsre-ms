"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { messageOpAction, type MessageOp } from "@/actions/webmail";
import { cn } from "@/components/ui";
import type { Folder } from "@/lib/webmail/mailbox";
import { useMail } from "../../../mail-context";
import { MoveMenu } from "../../move-menu";
import { Icon, ICON, ICONS, listHref } from "../../../ui";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Prints the open email: its header lines, then the email as shown (in a frame made for printing). */
function printEmail(from: HTMLElement, head: { subject: string; from: string; to: string; date: string }) {
  const shown = from.closest("article")?.querySelector<HTMLIFrameElement>("iframe[data-email]");
  if (!shown) return;
  const top = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:12px;color:#3f3f46;border-bottom:1px solid #d4d4d8;padding-bottom:10px;margin-bottom:16px"><div style="font-size:18px;font-weight:600;color:#09090b;margin-bottom:6px">${esc(head.subject)}</div><div><b>From:</b> ${esc(head.from)}</div><div><b>To:</b> ${esc(head.to)}</div><div><b>Date:</b> ${esc(head.date)}</div></div>`;
  const doc = shown.srcdoc.replace(/<body>/i, `<body>${top}`);
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc = doc;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  };
  document.body.appendChild(frame);
}

/** The command bar above an open email: Reply, Reply all, Forward, Delete, Junk, Mark unread, Flag. */
export function MessageActions({
  folder,
  uid,
  flagged: initialFlagged,
  print,
}: {
  folder: string;
  uid: number;
  flagged: boolean;
  print: { subject: string; from: string; to: string; date: string };
}) {
  const { base, folders, loadList, patchMessage, removeMessages, settleMessages, adjustUnseen, refreshFolders } = useMail();
  const router = useRouter();
  const searchParams = useSearchParams();
  const q = searchParams.get("q") ?? "";
  const p = Math.max(1, Number(searchParams.get("p")) || 1);
  const role = folders.find((f) => f.path === folder)?.role ?? null;
  const [flagged, setFlagged] = useState(initialFlagged);
  const [busy, setBusy] = useState<MessageOp | null>(null);
  const [failed, setFailed] = useState(false);
  const filter = searchParams.get("filter") || undefined;
  const all = searchParams.get("all") === "1" && Boolean(q || filter);
  const back = listHref(base, folder, { q, p, filter, all: all || undefined });
  const compose = (mode: string) => `${base}/compose?mode=${mode}&f=${encodeURIComponent(folder)}&u=${uid}`;

  async function run(op: MessageOp, target?: Folder) {
    const leaves = op !== "flag" && op !== "unflag" && op !== "unread" && op !== "read";
    setBusy(op);
    setFailed(false);
    // Off the list at once, and kept off while the mail server works, so a refresh can't show it again meanwhile.
    if (leaves) removeMessages([uid], folder);
    const res = await messageOpAction(folder, uid, op, target?.path).catch(() => ({ ok: false as const, error: "failed" as const }));
    if (leaves) settleMessages([uid], folder);
    setBusy(null);
    const reload = () => (all ? loadList("INBOX", q, 1, { quiet: true, filter, all: true }) : loadList(folder, q, p, { quiet: true, filter }));
    if (!res.ok) {
      if (res.error === "expired") router.replace(`${base}/login?error=expired`);
      else setFailed(true);
      if (leaves) void reload();
      return;
    }
    if (op === "flag" || op === "unflag") {
      setFlagged(op === "flag");
      patchMessage(uid, { flagged: op === "flag" });
      return;
    }
    if (op === "unread") {
      patchMessage(uid, { seen: false });
      adjustUnseen(folder, 1);
    } else {
      void reload();
      void refreshFolders();
    }
    router.push(back);
  }

  const moveOp: { op: MessageOp; label: string; icon: string } =
    role === "junk"
      ? { op: "inbox", label: "Not junk", icon: ICON.inbox }
      : role === "trash"
        ? { op: "inbox", label: "Restore", icon: ICON.inbox }
        : { op: "junk", label: "Junk", icon: ICON.junk };

  const hasArchive = folders.some((f) => f.role === "archive");
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50";
  return (
    <div className="sticky top-0 z-10 border-b border-zinc-200 bg-white/95 backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex h-12 items-center gap-0.5 overflow-x-auto px-2 md:px-3">
        <Link href={back} aria-label="Back to list" className={cn(btn, "md:hidden")}>
          <Icon d={ICON.back} className="size-5" />
        </Link>
        {role === "drafts" ? (
          <Link href={`${base}/compose?draft=${uid}`} className={btn} title="Edit draft">
            <Icon d={ICON.compose} /> <span>Edit draft</span>
          </Link>
        ) : null}
        <Link href={compose("reply")} className={btn} title="Reply">
          <Icon d={ICON.reply} /> <span className="hidden sm:inline">Reply</span>
        </Link>
        <Link href={compose("all")} className={btn} title="Reply all">
          <Icon d={ICON.replyAll} /> <span className="hidden sm:inline">Reply all</span>
        </Link>
        <Link href={compose("forward")} className={btn} title="Forward">
          <Icon d={ICON.forward} /> <span className="hidden sm:inline">Forward</span>
        </Link>
        <span className="mx-1 h-5 w-px shrink-0 bg-zinc-200" aria-hidden />
        <button type="button" disabled={busy !== null} onClick={() => void run("trash")} className={cn(btn, "hover:text-rose-700")} title={role === "trash" ? "Delete forever" : "Delete"}>
          <Icon d={ICON.trash} /> <span className="hidden lg:inline">{role === "trash" ? "Delete forever" : "Delete"}</span>
        </button>
        <button type="button" disabled={busy !== null} onClick={() => void run(moveOp.op)} className={btn} title={moveOp.label}>
          <Icon d={moveOp.icon} /> <span className="hidden lg:inline">{moveOp.label}</span>
        </button>
        {hasArchive && role !== "archive" && role !== "drafts" ? (
          <button type="button" disabled={busy !== null} onClick={() => void run("archive")} className={btn} title="Archive">
            <Icon d={ICONS.archive} /> <span className="hidden lg:inline">Archive</span>
          </button>
        ) : null}
        {role !== "drafts" ? <MoveMenu compact current={folder} onMove={(f) => void run("move", f)} /> : null}
        <button type="button" disabled={busy !== null} onClick={() => void run("unread")} className={btn} title="Mark as unread">
          <Icon d={ICON.unread} /> <span className="hidden xl:inline">Mark unread</span>
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void run(flagged ? "unflag" : "flag")}
          className={btn}
          title={flagged ? "Remove flag" : "Flag"}
          aria-pressed={flagged}
        >
          <Icon d={ICON.flag} className={flagged ? "fill-zinc-900" : ""} /> <span className="hidden xl:inline">{flagged ? "Flagged" : "Flag"}</span>
        </button>
        <button type="button" onClick={(e) => printEmail(e.currentTarget, print)} className={btn} title="Print">
          <Icon d={ICON.print} /> <span className="hidden xl:inline">Print</span>
        </button>
        {failed ? <span className="ms-2 shrink-0 text-xs text-rose-700">That didn&apos;t work. Try again.</span> : null}
      </div>
    </div>
  );
}
