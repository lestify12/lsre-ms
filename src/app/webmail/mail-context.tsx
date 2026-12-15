"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { Folder, MessageSummary } from "@/lib/webmail/mailbox";

export type ListData = { folder: Folder | null; messages: MessageSummary[]; total: number; page: number; pages: number };
export type ListState = { key: string; status: "loading" | "ready" | "error"; data: ListData | null };

type MailContextValue = {
  base: string;
  email: string;
  folders: Folder[];
  list: ListState;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  /** Loads a folder's list; quiet keeps the current list on screen while it refreshes. */
  loadList: (folder: string, q: string, p: number, opts?: { quiet?: boolean }) => Promise<void>;
  patchMessage: (uid: number, patch: Partial<MessageSummary>) => void;
  removeMessage: (uid: number) => void;
  adjustUnseen: (folder: string, delta: number) => void;
};

const MailContext = createContext<MailContextValue | null>(null);

export function useMail(): MailContextValue {
  const ctx = useContext(MailContext);
  if (!ctx) throw new Error("useMail outside MailProvider");
  return ctx;
}

export const listKey = (folder: string, q: string, p: number) => JSON.stringify([folder, q, p]);

/**
 * State the mail app keeps in the browser between screens: the folders with their unread counts and the email
 * list on screen. Opening an email then loads only the reading pane.
 */
export function MailProvider({ base, email, folders: initialFolders, children }: { base: string; email: string; folders: Folder[]; children: ReactNode }) {
  const [folders, setFolders] = useState(initialFolders);
  const [list, setList] = useState<ListState>({ key: "", status: "loading", data: null });
  const [menuOpen, setMenuOpen] = useState(false);
  const latest = useRef("");
  const router = useRouter();

  const loadList = useCallback(
    async (folder: string, q: string, p: number, opts: { quiet?: boolean } = {}) => {
      const key = listKey(folder, q, p);
      latest.current = key;
      if (!opts.quiet) setList((cur) => (cur.key === key && cur.data ? cur : { key, status: "loading", data: null }));
      const qs = new URLSearchParams({ f: folder });
      if (q) qs.set("q", q);
      if (p > 1) qs.set("p", String(p));
      try {
        const res = await fetch(`/api/webmail/list?${qs}`, { cache: "no-store" });
        if (res.status === 401) {
          router.replace(`${base}/login?error=expired`);
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as ListData & { folders: Folder[] };
        if (latest.current !== key) return; // a newer request has replaced this one
        if (json.folders.length) setFolders(json.folders);
        setList({ key, status: "ready", data: { folder: json.folder, messages: json.messages, total: json.total, page: json.page, pages: json.pages } });
      } catch {
        if (latest.current !== key) return;
        setList((cur) => (opts.quiet && cur.data ? cur : { key, status: "error", data: null }));
      }
    },
    [base, router],
  );

  const patchMessage = useCallback((uid: number, patch: Partial<MessageSummary>) => {
    setList((cur) => (cur.data ? { ...cur, data: { ...cur.data, messages: cur.data.messages.map((m) => (m.uid === uid ? { ...m, ...patch } : m)) } } : cur));
  }, []);

  const removeMessage = useCallback((uid: number) => {
    setList((cur) =>
      cur.data ? { ...cur, data: { ...cur.data, messages: cur.data.messages.filter((m) => m.uid !== uid), total: Math.max(0, cur.data.total - 1) } } : cur,
    );
  }, []);

  const adjustUnseen = useCallback((folder: string, delta: number) => {
    setFolders((cur) => cur.map((f) => (f.path === folder ? { ...f, unseen: Math.max(0, f.unseen + delta) } : f)));
  }, []);

  const value = useMemo(
    () => ({ base, email, folders, list, menuOpen, setMenuOpen, loadList, patchMessage, removeMessage, adjustUnseen }),
    [base, email, folders, list, menuOpen, loadList, patchMessage, removeMessage, adjustUnseen],
  );
  return <MailContext.Provider value={value}>{children}</MailContext.Provider>;
}
