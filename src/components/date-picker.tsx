"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { cn } from "./ui";
import { usePopupSide } from "./use-popup-side";

/** "2027-08-15" ↔ parts, in plain calendar days (no time zone shifts). */
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
function parse(v: string | undefined | null): { y: number; m: number; d: number } | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  return r ? { y: +r[1], m: +r[2] - 1, d: +r[3] } : null;
}
function todayIso() {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth(), t.getDate());
}
function addYears(v: string, n: number) {
  const p = parse(v)!;
  const last = new Date(Date.UTC(p.y + n, p.m + 1, 0)).getUTCDate();
  return iso(p.y + n, p.m, Math.min(p.d, last));
}

export function CalendarIcon({ className = "size-[17px]" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </svg>
  );
}

/**
 * A date box that opens a calendar: month and year pickers, arrows, today marked, and quick
 * Today / +1 year / +2 years / Clear. Posts "YYYY-MM-DD" through a hidden input named `name`.
 */
export function DatePicker({
  name,
  id,
  defaultValue,
  value: controlled,
  onChange,
  placeholder,
  disabled,
  min,
  max,
  className,
  invalid,
}: {
  name?: string;
  id?: string;
  defaultValue?: string | null;
  value?: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  className?: string;
  invalid?: boolean;
}) {
  const { locale, m } = useI18n();
  const [own, setOwn] = useState(defaultValue ?? "");
  const value = controlled ?? own;
  const sel = parse(value);
  const today = todayIso();
  const start = sel ?? parse(today)!;
  const [view, setView] = useState({ y: start.y, m: start.m });
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const up = usePopupSide(open, buttonRef, popRef);
  const tag = locale === "ar" ? "ar-AE" : "en-GB";

  const monthNames = useMemo(
    () => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(tag, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2020, i, 1)))),
    [tag],
  );
  const dayNames = useMemo(
    // 2024-01-01 was a Monday.
    () => Array.from({ length: 7 }, (_, i) => locale === "ar"
          ? new Intl.DateTimeFormat(tag, { weekday: "narrow", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i)))
          : new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i))).slice(0, 2)),
    [tag, locale],
  );
  const shown = sel ? new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(sel.y, sel.m, sel.d))) : "";

  // Follow the form when it is reset (e.g. cleared after saving).
  useEffect(() => {
    const form = boxRef.current?.closest("form");
    if (!form) return;
    const reset = () => setOwn(defaultValue ?? "");
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [defaultValue]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  function set(v: string) {
    if (controlled === undefined) setOwn(v);
    onChange?.(v);
    setOpen(false);
    buttonRef.current?.focus();
  }
  const allowed = (v: string) => (!min || v >= min) && (!max || v <= max);

  // Six weeks starting on the Monday on or before the 1st.
  const first = new Date(Date.UTC(view.y, view.m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => {
    const dt = new Date(Date.UTC(view.y, view.m, 1 - lead + i));
    return { v: iso(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()), d: dt.getUTCDate(), inMonth: dt.getUTCMonth() === view.m };
  });
  const years = Array.from({ length: 41 }, (_, i) => start.y - 20 + i);
  const move = (n: number) => setView((v) => ({ y: v.y + Math.floor((v.m + n) / 12), m: (((v.m + n) % 12) + 12) % 12 }));
  const chip = "rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-200";

  return (
    <div ref={boxRef} className={cn("relative", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setView({ y: start.y, m: start.m });
          setOpen((o) => !o);
        }}
        className={cn(
          "flex h-11 w-full items-center gap-2.5 rounded-xl border bg-white px-3.5 text-start text-sm shadow-xs transition",
          "focus:outline-none focus-visible:border-brand-700 focus-visible:ring-4 focus-visible:ring-brand-700/10 disabled:bg-zinc-100 disabled:text-zinc-400",
          open ? "border-brand-700 ring-4 ring-brand-700/10" : invalid ? "border-red-400 ring-4 ring-red-400/10" : "border-zinc-200 hover:border-zinc-300 group-data-[invalid]/field:border-red-400 group-data-[invalid]/field:ring-4 group-data-[invalid]/field:ring-red-400/10",
        )}
      >
        <CalendarIcon className={cn("size-[17px] shrink-0", open ? "text-brand-700" : "text-zinc-400")} />
        <span className={cn("truncate", shown ? "text-zinc-900" : "text-zinc-400")}>{shown || placeholder || m.common.pickDate}</span>
      </button>
      {open ? (
        <div ref={popRef} role="dialog" className={cn("absolute start-0 z-40", up ? "bottom-full mb-2" : "top-full mt-2", "w-[19.5rem] rounded-2xl bg-white p-4 shadow-[0_12px_40px_-8px_rgba(11,21,34,.25)] ring-1 ring-zinc-200")}>
          <div className="mb-3 flex items-center justify-between gap-1">
            <button type="button" aria-label={m.common.previousMonth} onClick={() => move(-1)} className="grid size-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100">
              <svg aria-hidden viewBox="0 0 20 20" className="size-4 rtl:rotate-180"><path d="M12 5l-5 5 5 5" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <div className="flex gap-1">
              <select aria-label={m.common.month} value={view.m} onChange={(e) => setView((v) => ({ ...v, m: +e.target.value }))} className="cursor-pointer appearance-none rounded-lg bg-transparent px-2 py-1 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 focus:outline-none">
                {monthNames.map((n, i) => (
                  <option key={i} value={i}>{n}</option>
                ))}
              </select>
              <select aria-label={m.common.year} value={view.y} onChange={(e) => setView((v) => ({ ...v, y: +e.target.value }))} className="cursor-pointer appearance-none rounded-lg bg-transparent px-2 py-1 text-sm font-semibold text-zinc-900 hover:bg-zinc-100 focus:outline-none">
                {years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <button type="button" aria-label={m.common.nextMonth} onClick={() => move(1)} className="grid size-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100">
              <svg aria-hidden viewBox="0 0 20 20" className="size-4 rtl:rotate-180"><path d="M8 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-zinc-400">
            {dayNames.map((d, i) => (
              <span key={i} className="py-1">{d}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-y-1 text-center text-[13px]">
            {cells.map((c) => {
              const isSel = c.v === value;
              const ok = allowed(c.v);
              return (
                <button
                  key={c.v}
                  type="button"
                  disabled={!ok}
                  onClick={() => set(c.v)}
                  className={cn(
                    "mx-auto grid size-9 place-items-center rounded-full tabular-nums transition",
                    isSel ? "bg-brand-700 font-semibold text-white" : c.inMonth ? "text-zinc-800 hover:bg-zinc-100" : "text-zinc-300 hover:bg-zinc-50",
                    c.v === today && !isSel && "font-semibold ring-1 ring-zinc-300 ring-inset",
                    !ok && "cursor-not-allowed opacity-30 hover:bg-transparent",
                  )}
                >
                  {c.d}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
            <button type="button" className={chip} onClick={() => set(today)}>{m.common.todayDate}</button>
            <button type="button" className={chip} onClick={() => set(addYears(today, 1))}>{m.common.plusYear}</button>
            <button type="button" className={chip} onClick={() => set(addYears(today, 2))}>{m.common.plusYears}</button>
            {value ? (
              <button type="button" className="ms-auto text-xs font-medium text-zinc-500 hover:text-zinc-800" onClick={() => set("")}>{m.common.clearChoice}</button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
