"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { startComposeAction } from "@/actions/webmail";
import type { ComposeDefaults, ComposeRequest } from "@/lib/webmail/compose";
import { useMail } from "../../mail-context";
import { ComposeForm, type ComposeWindowLink } from "./compose-form";

/** At most this many compose windows; opening another puts the oldest away in Drafts. */
const MAX_WINDOWS = 2;
/** Sent after an email is sent or saved to Drafts, so the list on screen reads again. */
export const MAIL_REFRESH_EVENT = "mail-refresh";

type View = "open" | "min" | "max";
type Win = {
  id: number;
  title: string;
  subject: string;
  view: View;
  defaults: ComposeDefaults | null;
  error: string | null;
};

const ComposeContext = createContext<{ open: (query: string) => void } | null>(null);

export function useCompose() {
  const ctx = useContext(ComposeContext);
  if (!ctx) throw new Error("useCompose outside ComposeDock");
  return ctx;
}

const narrow = () => window.matchMedia("(max-width: 767px)").matches;

function requestOf(query: string): ComposeRequest {
  const sp = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  const req: ComposeRequest = {};
  for (const k of ["mode", "f", "u", "draft", "to"] as const) {
    const v = sp.get(k);
    if (v) req[k] = v;
  }
  return req;
}

/**
 * Compose windows, like Gmail: they open over the mail (no page change), can be minimised to a bar that shows the
 * subject, or made bigger. Closing one saves it to Drafts. Two fit side by side; a third puts the oldest in Drafts.
 */
export function ComposeDock({ children }: { children: ReactNode }) {
  const { base, refreshFolders } = useMail();
  const router = useRouter();
  const [wins, setWins] = useState<Win[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const nextId = useRef(1);
  const closers = useRef(new Map<number, () => Promise<boolean>>());
  const winsRef = useRef(wins);
  useEffect(() => {
    winsRef.current = wins;
  });

  const say = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 3500);
  }, []);

  const remove = useCallback((id: number) => {
    closers.current.delete(id);
    setWins((list) => list.filter((w) => w.id !== id));
  }, []);

  const changed = useCallback(() => {
    window.dispatchEvent(new Event(MAIL_REFRESH_EVENT));
    void refreshFolders();
  }, [refreshFolders]);

  const open = useCallback(
    (query: string) => {
      const req = requestOf(query);
      const id = nextId.current++;
      const title = req.draft ? "Draft" : req.mode === "forward" ? "Forward" : req.mode === "all" ? "Reply all" : req.mode === "reply" ? "Reply" : "New message";
      const phone = narrow();
      setWins((list) => [...list.map((w) => (phone || w.view === "max" ? { ...w, view: "min" as View } : w)), { id, title, subject: "", view: "open", defaults: null, error: null }]);

      // Too many: the oldest that isn't being sent goes to Drafts.
      const others = winsRef.current;
      if (others.length >= MAX_WINDOWS) {
        void (async () => {
          for (const old of others.slice(0, others.length - MAX_WINDOWS + 1)) {
            const close = closers.current.get(old.id);
            if (!close) remove(old.id);
            else await close();
          }
        })();
      }

      void startComposeAction(req).then(
        (res) => {
          if (!res.ok) {
            if (res.error === "expired") router.push(`${base}/login?error=expired`);
            setWins((list) => list.map((w) => (w.id === id ? { ...w, error: "This email couldn't be opened. Close it and try again." } : w)));
            return;
          }
          setWins((list) => list.map((w) => (w.id === id ? { ...w, title: res.title === "New email" ? "New message" : res.title, subject: res.defaults.subject, defaults: res.defaults } : w)));
        },
        () => setWins((list) => list.map((w) => (w.id === id ? { ...w, error: "This email couldn't be opened. Close it and try again." } : w))),
      );
    },
    [base, remove, router],
  );

  // Every "New email", Reply, Forward and draft link in the app opens a window instead of a page.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== `${base}/compose`) return;
      e.preventDefault();
      e.stopPropagation();
      open(url.search);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [base, open]);

  const setView = (id: number, view: View) =>
    setWins((list) => list.map((w) => (w.id === id ? { ...w, view } : phoneOrMax(view) && w.view !== "min" ? { ...w, view: "min" } : w)));
  // On a phone (or when made big) only one window shows at a time.
  const phoneOrMax = (view: View) => view === "max" || (view === "open" && narrow());

  const anyMax = wins.some((w) => w.view === "max");
  // Minimised bars stack at the bottom of a phone screen: the round compose button moves up above them.
  const bars = wins.filter((w) => w.view === "min").length;
  useEffect(() => {
    document.documentElement.style.setProperty("--compose-bars", `${bars * 2.75}rem`);
  }, [bars]);

  return (
    <ComposeContext.Provider value={{ open }}>
      {children}
      {anyMax ? <div className="fixed inset-0 z-40 bg-zinc-900/40 motion-safe:animate-[drawer-fade_180ms_ease-out]" aria-hidden onClick={() => setWins((l) => l.map((w) => (w.view === "max" ? { ...w, view: "open" } : w)))} /> : null}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col items-stretch md:start-auto md:flex-row md:items-end md:justify-end md:gap-3 md:pe-4">
        {wins.map((w) => (
          <ComposeWindow
            key={w.id}
            win={w}
            onView={(v) => setView(w.id, v)}
            onSubject={(subject) => setWins((list) => list.map((x) => (x.id === w.id ? { ...x, subject } : x)))}
            register={(close) => closers.current.set(w.id, close)}
            onDone={(how, detail) => {
              remove(w.id);
              if (how === "sent") say("Your email was sent.");
              else if (how === "discarded") say("Draft discarded.");
              if (how !== "closed") return changed();
              if (!detail?.saving) return;
              say("Saving to Drafts…");
              void detail.saving.then(
                (ok) => (say(ok ? "Saved to Drafts." : "The draft couldn't be saved."), ok && changed()),
                () => say("The draft couldn't be saved."),
              );
            }}
          />
        ))}
      </div>
      {toast ? (
        <div role="status" aria-live="polite" className="fixed bottom-4 start-4 z-[60] rounded-lg bg-zinc-900 px-4 py-2.5 text-sm text-white shadow-lg motion-safe:animate-rise-in">
          {toast}
        </div>
      ) : null}
    </ComposeContext.Provider>
  );
}

function ComposeWindow({
  win,
  onView,
  onSubject,
  onDone,
  register,
}: {
  win: Win;
  onView: (view: View) => void;
  onSubject: (subject: string) => void;
  onDone: ComposeWindowLink["onDone"];
  register: ComposeWindowLink["register"];
}) {
  const closer = useRef<(() => Promise<boolean>) | null>(null);
  const label = win.subject.trim() || win.title;
  const min = win.view === "min";
  const max = win.view === "max";

  async function close() {
    if (closer.current) await closer.current();
    else onDone("closed", { saving: null });
  }

  const iconBtn = "grid size-8 place-items-center rounded-md text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900";
  const frame = min
    ? "w-full md:w-72 md:rounded-t-xl"
    : max
      ? "fixed inset-0 z-50 md:inset-x-[8%] md:inset-y-6 md:rounded-xl"
      : "fixed inset-0 z-50 md:static md:z-auto md:h-[min(38rem,calc(100dvh-4.5rem))] md:w-[34rem] md:rounded-t-xl";

  return (
    <section
      role="dialog"
      aria-label={label}
      className={`pointer-events-auto flex flex-col overflow-hidden border border-zinc-200 bg-white shadow-2xl motion-safe:animate-rise-in ${frame}`}
    >
      <header
        className={`flex h-11 shrink-0 cursor-pointer items-center gap-1 bg-zinc-100 ps-4 pe-1.5 ${min ? "" : "border-b border-zinc-200"}`}
        style={min ? undefined : { paddingTop: "env(safe-area-inset-top)" }}
        onClick={() => onView(min ? "open" : "min")}
      >
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-900">{label}</h2>
        <button type="button" className={iconBtn} aria-label={min ? "Open" : "Minimise"} title={min ? "Open" : "Minimise"} onClick={(e) => (e.stopPropagation(), onView(min ? "open" : "min"))}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-4" aria-hidden>
            {min ? <path d="M6 15l6-6 6 6" /> : <path d="M6 18h12" />}
          </svg>
        </button>
        <button
          type="button"
          className={`${iconBtn} max-md:hidden`}
          aria-label={max ? "Exit full screen" : "Full screen"}
          title={max ? "Exit full screen" : "Full screen"}
          onClick={(e) => (e.stopPropagation(), onView(max ? "open" : "max"))}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden>
            {max ? <path d="M9 4v5H4M15 20v-5h5M20 9h-5V4M4 15h5v5" /> : <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />}
          </svg>
        </button>
        <button type="button" className={iconBtn} aria-label="Save to Drafts and close" title="Save to Drafts and close" onClick={(e) => (e.stopPropagation(), void close())}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-4" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      {/* Kept while minimised, so nothing typed is lost. */}
      <div className={min ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
        {win.error ? (
          <p role="alert" className="m-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {win.error}
          </p>
        ) : win.defaults ? (
          <ComposeForm
            defaults={win.defaults}
            win={{
              onDone,
              onSubject,
              register: (close) => {
                closer.current = close;
                register(close);
              },
            }}
          />
        ) : (
          <div className="space-y-3 p-4" aria-busy>
            <div className="h-9 animate-pulse rounded bg-zinc-100" />
            <div className="h-9 animate-pulse rounded bg-zinc-100" />
            <div className="h-40 animate-pulse rounded bg-zinc-100" />
          </div>
        )}
      </div>
    </section>
  );
}
