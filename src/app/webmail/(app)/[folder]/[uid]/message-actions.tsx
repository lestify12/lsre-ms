"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { messageOpAction, type MessageOp } from "@/actions/webmail";
import { cn } from "@/components/ui";
import { useMail } from "../../../mail-context";
import { Icon, ICON, listHref } from "../../../ui";

/** The command bar above an open email: Reply, Reply all, Forward, Delete, Junk, Mark unread, Flag. */
export function MessageActions({ folder, uid, flagged: initialFlagged }: { folder: string; uid: number; flagged: boolean }) {
  const { base, folders, loadList, patchMessage, removeMessage, adjustUnseen } = useMail();
  const router = useRouter();
  const searchParams = useSearchParams();
  const q = searchParams.get("q") ?? "";
  const p = Math.max(1, Number(searchParams.get("p")) || 1);
  const role = folders.find((f) => f.path === folder)?.role ?? null;
  const [flagged, setFlagged] = useState(initialFlagged);
  const [busy, setBusy] = useState<MessageOp | null>(null);
  const [failed, setFailed] = useState(false);
  const back = listHref(base, folder, { q, p });
  const compose = (mode: string) => `${base}/compose?mode=${mode}&f=${encodeURIComponent(folder)}&u=${uid}`;

  async function run(op: MessageOp) {
    setBusy(op);
    setFailed(false);
    const res = await messageOpAction(folder, uid, op);
    setBusy(null);
    if (!res.ok) {
      if (res.error === "expired") router.replace(`${base}/login?error=expired`);
      else setFailed(true);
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
      removeMessage(uid);
      void loadList(folder, q, p, { quiet: true });
    }
    router.push(back);
  }

  const moveOp: { op: MessageOp; label: string; icon: string } =
    role === "junk"
      ? { op: "inbox", label: "Not junk", icon: ICON.inbox }
      : role === "trash"
        ? { op: "inbox", label: "Restore", icon: ICON.inbox }
        : { op: "junk", label: "Junk", icon: ICON.junk };

  const btn = "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50";
  return (
    <div className="sticky top-0 z-10 border-b border-zinc-200 bg-white/95 backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex h-12 items-center gap-0.5 overflow-x-auto px-2 md:px-3">
        <Link href={back} aria-label="Back to list" className={cn(btn, "md:hidden")}>
          <Icon d={ICON.back} className="size-5" />
        </Link>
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
        {failed ? <span className="ms-2 shrink-0 text-xs text-rose-700">That didn&apos;t work. Try again.</span> : null}
      </div>
    </div>
  );
}
