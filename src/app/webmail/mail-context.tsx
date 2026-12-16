"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Folder, MessageSummary } from "@/lib/webmail/mailbox";

export type ListData = { folder: Folder | null; messages: MessageSummary[]; total: number; page: number; pages: number };
export type ListState = { key: string; status: "loading" | "ready" | "error"; data: ListData | null };

export type MailAccount = { email: string; name: string; active: boolean };

type MailContextValue = {
  base: string;
  email: string;
  /** Every mailbox signed in on this browser, for the account switcher. */
  accounts: MailAccount[];
  /** Unread Inbox emails in each other signed-in mailbox (null: couldn't check; "expired": password changed). */
  otherUnread: Record<string, number | "expired" | null>;
  folders: Folder[];
  list: ListState;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  /** Loads a folder's list; quiet keeps the current list on screen while it refreshes. */
  loadList: (folder: string, q: string, p: number, opts?: ListOptions) => Promise<void>;
  patchMessage: (uid: number, patch: Partial<MessageSummary>) => void;
  patchMessages: (uids: number[], patch: Partial<MessageSummary>) => void;
  /**
   * Takes emails in `folder` off the list at once, and keeps them off any list that loads until
   * settleMessages is called (when the mail server has answered).
   */
  removeMessages: (uids: number[], folder: string) => void;
  /** The mail server has answered for these emails: lists load as the server has them again. */
  settleMessages: (uids: number[], folder: string) => void;
  adjustUnseen: (folder: string, delta: number) => void;
  /** Reads the folders (and unread counts) again, after a folder was added, renamed or removed. */
  refreshFolders: () => Promise<void>;
};

/** Device settings for alerts (kept in this browser). */
export const ALERTS_KEY = "mail-alerts";
export const SOUND_KEY = "mail-sound";
const CHECK_MS = 45_000;
/** How often to count unread emails in the other signed-in mailboxes. */
const OTHERS_MS = 120_000;

function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tone = (freq: number, at: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.3);
    };
    tone(880, 0);
    tone(1320, 0.14);
    setTimeout(() => void ctx.close(), 800);
  } catch {
    // No sound on this device.
  }
}

const MailContext = createContext<MailContextValue | null>(null);

export function useMail(): MailContextValue {
  const ctx = useContext(MailContext);
  if (!ctx) throw new Error("useMail outside MailProvider");
  return ctx;
}

/** quiet: keep the list on screen while it refreshes; filter: unread | flagged | files; all: every folder. */
export type ListOptions = { quiet?: boolean; filter?: string; all?: boolean };

export const listKey = (folder: string, q: string, p: number, filter = "", all = false) => JSON.stringify([folder, q, p, filter, all]);

/**
 * State the mail app keeps in the browser between screens: the folders with their unread counts and the email
 * list on screen. Opening an email then loads only the reading pane.
 */
export function MailProvider({
  base,
  email,
  accounts,
  folders: initialFolders,
  children,
}: {
  base: string;
  email: string;
  accounts: MailAccount[];
  folders: Folder[];
  children: ReactNode;
}) {
  const [folders, setFolders] = useState(initialFolders);
  const [list, setList] = useState<ListState>({ key: "", status: "loading", data: null });
  const [menuOpen, setMenuOpen] = useState(false);
  const latest = useRef("");
  const router = useRouter();
  // Emails being moved or deleted ("folder\nuid"): kept off every list until the mail server has answered.
  const hidden = useRef(new Set<string>());
  // Goes up with every change made on screen. A quiet refresh that started before a change is dropped, so an
  // older copy of the list can't bring back an email that was just deleted.
  const changes = useRef(0);

  const loadList = useCallback(
    async (folder: string, q: string, p: number, opts: ListOptions = {}) => {
      const key = listKey(folder, q, p, opts.filter ?? "", Boolean(opts.all));
      latest.current = key;
      const startedAt = changes.current;
      if (!opts.quiet) setList((cur) => (cur.key === key && cur.data ? cur : { key, status: "loading", data: null }));
      const qs = new URLSearchParams({ f: folder });
      if (q) qs.set("q", q);
      if (p > 1) qs.set("p", String(p));
      if (opts.filter) qs.set("filter", opts.filter);
      if (opts.all) qs.set("all", "1");
      try {
        const res = await fetch(`/api/webmail/list?${qs}`, { cache: "no-store" });
        if (res.status === 401) {
          router.replace(`${base}/login?error=expired`);
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as ListData & { folders: Folder[] };
        if (latest.current !== key) return; // a newer request has replaced this one
        if (opts.quiet && changes.current !== startedAt) return; // made before the latest change on screen
        if (json.folders.length) setFolders(json.folders);
        const listFolder = json.folder?.path ?? folder;
        const messages = json.messages.filter((m) => !hidden.current.has(`${m.folder ?? listFolder}\n${m.uid}`));
        const total = Math.max(0, json.total - (json.messages.length - messages.length));
        setList({ key, status: "ready", data: { folder: json.folder, messages, total, page: json.page, pages: json.pages } });
      } catch {
        if (latest.current !== key) return;
        setList((cur) => (opts.quiet && cur.data ? cur : { key, status: "error", data: null }));
      }
    },
    [base, router],
  );

  const patchMessage = useCallback((uid: number, patch: Partial<MessageSummary>) => {
    changes.current++;
    setList((cur) => (cur.data ? { ...cur, data: { ...cur.data, messages: cur.data.messages.map((m) => (m.uid === uid ? { ...m, ...patch } : m)) } } : cur));
  }, []);

  const patchMessages = useCallback((uids: number[], patch: Partial<MessageSummary>) => {
    changes.current++;
    const set = new Set(uids);
    setList((cur) => (cur.data ? { ...cur, data: { ...cur.data, messages: cur.data.messages.map((m) => (set.has(m.uid) ? { ...m, ...patch } : m)) } } : cur));
  }, []);

  const removeMessages = useCallback((uids: number[], folder: string) => {
    changes.current++;
    for (const uid of uids) hidden.current.add(`${folder}\n${uid}`);
    setList((cur) => {
      if (!cur.data) return cur;
      const listFolder = cur.data.folder?.path;
      const messages = cur.data.messages.filter((m) => !hidden.current.has(`${m.folder ?? listFolder}\n${m.uid}`));
      return { ...cur, data: { ...cur.data, messages, total: Math.max(0, cur.data.total - (cur.data.messages.length - messages.length)) } };
    });
  }, []);

  const settleMessages = useCallback((uids: number[], folder: string) => {
    changes.current++;
    for (const uid of uids) hidden.current.delete(`${folder}\n${uid}`);
  }, []);

  // ---- New mail while the app is open -------------------------------------------------------------------
  const lastUid = useRef(0);
  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  }, [list]);

  const check = useCallback(async () => {
    const res = await fetch(`/api/webmail/check?since=${lastUid.current}`, { cache: "no-store" }).catch(() => null);
    if (!res) return;
    if (res.status === 401) {
      router.replace(`${base}/login?error=expired`);
      return;
    }
    if (!res.ok) return;
    const data = (await res.json()) as { folders: Folder[]; latestUid: number; fresh: MessageSummary[] };
    if (data.folders.length) setFolders(data.folders);
    const first = lastUid.current === 0;
    lastUid.current = Math.max(lastUid.current, data.latestUid);
    if (first || !data.fresh.length) return;
    // The inbox list on screen shows them at once.
    const [folder, q, p, filter, all] = JSON.parse(listRef.current.key || "[null]") as [string | null, string, number, string, boolean];
    if (folder === "INBOX" && !q && !all) void loadList("INBOX", "", p, { quiet: true, filter: filter || undefined });
    let alerts = "on";
    let sound = "on";
    try {
      alerts = localStorage.getItem(ALERTS_KEY) ?? "on";
      sound = localStorage.getItem(SOUND_KEY) ?? "on";
    } catch {}
    if (sound === "on") beep();
    if (alerts === "on" && typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
      for (const m of data.fresh.slice(0, 3)) {
        const n = new Notification(m.from?.name || m.from?.address || "New email", {
          body: `${m.subject || "(no subject)"}${m.preview ? `\n${m.preview}` : ""}`,
          icon: "/icons/mail-192.png",
          tag: `mail-${m.uid}`,
        });
        n.onclick = () => {
          window.focus();
          router.push(`${base}/INBOX/${m.uid}`);
          n.close();
        };
      }
    }
  }, [base, router, loadList]);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), CHECK_MS);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [check]);

  // ---- Unread emails in the other mailboxes signed in on this browser -------------------------------------
  const [otherUnread, setOtherUnread] = useState<Record<string, number | "expired" | null>>({});
  const hasOthers = accounts.length > 1;
  useEffect(() => {
    if (!hasOthers) return;
    let stopped = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await fetch("/api/webmail/accounts", { cache: "no-store" }).catch(() => null);
      if (!res?.ok || stopped) return;
      const data = (await res.json().catch(() => null)) as { counts?: Record<string, number | "expired" | null> } | null;
      if (data?.counts && !stopped) setOtherUnread(data.counts);
    };
    void load();
    const timer = window.setInterval(() => void load(), OTHERS_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [hasOthers]);

  const refreshFolders = useCallback(async () => {
    await check();
  }, [check]);

  // Unread count in the tab title and on the app's icon.
  const pathname = usePathname();
  const inboxUnseen = folders.find((f) => f.role === "inbox")?.unseen ?? 0;
  useEffect(() => {
    const t = window.setTimeout(() => {
      const plain = document.title.replace(/^\(\d+\)\s*/, "");
      document.title = inboxUnseen ? `(${inboxUnseen}) ${plain}` : plain;
    }, 50);
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (inboxUnseen) nav.setAppBadge?.(inboxUnseen).catch(() => undefined);
    else nav.clearAppBadge?.().catch(() => undefined);
    return () => window.clearTimeout(t);
  }, [inboxUnseen, pathname]);

  const adjustUnseen = useCallback((folder: string, delta: number) => {
    setFolders((cur) => cur.map((f) => (f.path === folder ? { ...f, unseen: Math.max(0, f.unseen + delta) } : f)));
  }, []);

  const value = useMemo(
    () => ({ base, email, accounts, otherUnread, folders, list, menuOpen, setMenuOpen, loadList, patchMessage, patchMessages, removeMessages, settleMessages, adjustUnseen, refreshFolders }),
    [base, email, accounts, otherUnread, folders, list, menuOpen, loadList, patchMessage, patchMessages, removeMessages, settleMessages, adjustUnseen, refreshFolders],
  );
  return <MailContext.Provider value={value}>{children}</MailContext.Provider>;
}
