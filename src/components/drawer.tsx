"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/i18n/client";
import { buttonClass, cn } from "./ui";

/**
 * Forms open in a drawer that slides in from the side, so pages show only tables and details.
 *
 * - <FormDrawer> is a button that opens a drawer holding its children (usually an <ActionForm>).
 * - <RouteDrawer> is the drawer for a "new …" page opened from a list (an intercepted route): closing it goes back.
 *
 * An <ActionForm> inside closes the drawer itself when it saves (see form.tsx), unless it has a message to show.
 */

const noSubscribe = () => () => {};

type DrawerContextValue = { close: () => void };
const DrawerContext = createContext<DrawerContextValue | null>(null);

/** The drawer around the current form, if any. */
export function useDrawer() {
  return use(DrawerContext);
}

export type DrawerSize = "md" | "lg" | "xl";
const WIDTH: Record<DrawerSize, string> = { md: "sm:max-w-md", lg: "sm:max-w-xl", xl: "sm:max-w-3xl" };

function DrawerPanel({
  title,
  description,
  size = "lg",
  onClose,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  size?: DrawerSize;
  onClose: () => void;
  children: ReactNode;
}) {
  const { m } = useI18n();
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // Slide out, then close. People who ask for less motion get no animation (see globals.css).
  const close = () => {
    if (closing) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return closeRef.current();
    setClosing(true);
    window.setTimeout(() => closeRef.current(), 200);
  };
  const closeLatest = useRef(close);
  useEffect(() => {
    closeLatest.current = close;
  });
  // The drawer goes into <body>, which exists only in the browser: render nothing on the server.
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);

  useEffect(() => {
    if (!inBrowser) return;
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus the first field (not on phones, where the keyboard would cover the drawer at once).
    const first = panel.current?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select, textarea");
    if (first && window.matchMedia("(min-width: 640px)").matches) first.focus({ preventScroll: true });
    else panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeLatest.current();
      }
      // Keep Tab inside the drawer.
      if (e.key === "Tab" && panel.current) {
        const items = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])")];
        if (!items.length) return;
        const [a, z] = [items[0], items[items.length - 1]];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, [inBrowser]);

  if (!inBrowser) return null;
  return createPortal(
    <DrawerContext value={{ close }}>
      <div className="fixed inset-0 z-50 flex justify-end" data-drawer>
        <div aria-hidden className={cn("absolute inset-0 bg-zinc-950/30 backdrop-blur-[1px]", closing ? "drawer-fade-out" : "drawer-fade-in")} onClick={close} />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={cn(
            "relative flex h-full w-full flex-col bg-white shadow-2xl outline-none",
            WIDTH[size],
            closing ? "drawer-slide-out" : "drawer-slide-in",
          )}
        >
          <header className="flex shrink-0 items-start gap-3 border-b border-zinc-200 px-5 py-4">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="text-base font-semibold text-zinc-900">
                {title}
              </h2>
              {description ? <p className="mt-0.5 text-sm text-zinc-500">{description}</p> : null}
            </div>
            <button type="button" onClick={close} aria-label={m.common.close} className="-me-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-4.5" aria-hidden>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </header>
          <div className="drawer-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
        </div>
      </div>
    </DrawerContext>,
    document.body,
  );
}

/** A button that opens a drawer with `children` (a form). The drawer's content is made fresh each time it opens. */
export function FormDrawer({
  label,
  title,
  description,
  size,
  variant = "secondary",
  buttonSize = "sm",
  className,
  icon,
  defaultOpen = false,
  children,
}: {
  /** Open as soon as the page shows (e.g. arriving from a link meant to fill this form). */
  defaultOpen?: boolean;
  /** The button's text. */
  label: ReactNode;
  /** The drawer's heading (defaults to the button's text). */
  title?: ReactNode;
  description?: ReactNode;
  size?: DrawerSize;
  /** "bare": no built-in look, only `className` (for buttons that must match their neighbours exactly). */
  variant?: "primary" | "secondary" | "danger" | "ghost" | "link" | "bare";
  buttonSize?: "sm" | "md";
  className?: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn(variant === "bare" ? null : variant === "link" ? "inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline" : buttonClass(variant, buttonSize), className)}
      >
        {icon}
        {label}
      </button>
      {open ? (
        <DrawerPanel title={title ?? label} description={description} size={size} onClose={() => setOpen(false)}>
          {children}
        </DrawerPanel>
      ) : null}
    </>
  );
}

/** The drawer for a page opened over a list (an intercepted route). Closing it returns to the list. */
export function RouteDrawer({ title, description, size, children }: { title: ReactNode; description?: ReactNode; size?: DrawerSize; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // The drawer belongs to the address it opened at. After moving on (e.g. to the record the form just made) the
  // slot still holds it, so hide it there; going back to that address shows it again.
  const [openedAt] = useState(pathname);
  if (pathname !== openedAt) return null;
  return (
    <DrawerPanel title={title} description={description} size={size} onClose={() => router.back()}>
      {children}
    </DrawerPanel>
  );
}

/** A drawer opened by the page's address (e.g. `?day=…`). Closing it goes to `closeHref`, without adding a history entry. */
export function UrlDrawer({ title, description, size, closeHref, children }: { title: ReactNode; description?: ReactNode; size?: DrawerSize; closeHref: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <DrawerPanel title={title} description={description} size={size} onClose={() => router.replace(closeHref, { scroll: false })}>
      {children}
    </DrawerPanel>
  );
}

/** Shown while a drawer's form loads. */
export function DrawerLoading() {
  const { m } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [openedAt] = useState(pathname);
  if (pathname !== openedAt) return null;
  return (
    <DrawerPanel title={<span className="text-zinc-400">{m.common.loading}</span>} onClose={() => router.back()}>
      <div className="space-y-5" aria-busy="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2">
            <div className="h-3 w-24 animate-pulse rounded bg-zinc-100" />
            <div className="h-10 animate-pulse rounded-lg bg-zinc-100" />
          </div>
        ))}
      </div>
    </DrawerPanel>
  );
}

/** Event a form sends when it saved and closed its drawer, so the person still sees that it worked. */
export const SAVED_EVENT = "lsre-saved";

/** A short note at the bottom of the screen after a drawer saves ("Saved", "Invitation sent"…). */
export function SavedToast() {
  const [note, setNote] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    let timer = 0;
    const onSaved = (e: Event) => {
      setNote({ text: (e as CustomEvent<string>).detail, key: Date.now() });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNote(null), 2600);
    };
    window.addEventListener(SAVED_EVENT, onSaved);
    return () => {
      window.removeEventListener(SAVED_EVENT, onSaved);
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 lg:bottom-8">
      {note ? (
        <div key={note.key} className="motion-safe:animate-rise-in flex items-center gap-2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white shadow-lg">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="size-4 text-emerald-400" aria-hidden>
            <path d="m5 12 4.5 4.5L19 7" />
          </svg>
          {note.text}
        </div>
      ) : null}
    </div>
  );
}
