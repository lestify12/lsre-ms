"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { Field } from "./form";
import { cn } from "./ui";
import { usePopupSide } from "./use-popup-side";

export type SearchOption = { value: string; label: string; /** Shown greyed on the right, and searched too (e.g. the developer). */ hint?: string };

const SHOWN = 60;

/** Lower case, no accents, "&" as "and", letters and digits only. */
const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9\u0600-\u06ff]/g, "");

/**
 * A dropdown with a search box at the top, for long lists (projects, developers, communities).
 * In a form it posts its value through a hidden input named `name`. Pass `value` and `onChange` to control it.
 */
export function SearchSelect({
  name,
  options,
  defaultValue = "",
  value: controlled,
  onChange,
  placeholder,
  required,
  disabled,
  id,
  className,
}: {
  name?: string;
  options: SearchOption[];
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  const { m } = useI18n();
  const [own, setOwn] = useState(defaultValue);
  const value = controlled ?? own;
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const keyed = useMemo(() => options.map((o) => ({ o, hay: norm(o.label) + " " + norm(o.hint ?? "") })), [options]);
  const found = useMemo(() => {
    const words = q.split(/\s+/).map(norm).filter(Boolean);
    if (words.length === 0) return options;
    return keyed.filter((k) => words.every((w) => k.hay.includes(w))).map((k) => k.o);
  }, [keyed, options, q]);
  const shown = found.slice(0, SHOWN);
  const up = usePopupSide(open, buttonRef, popRef);
  const selected = options.find((o) => o.value === value) ?? null;

  useEffect(() => {
    const form = boxRef.current?.closest("form");
    if (!form) return;
    const reset = () => setOwn(defaultValue);
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [defaultValue]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function pick(v: string) {
    if (controlled === undefined) setOwn(v);
    onChange?.(v);
    setOpen(false);
    setQ("");
    buttonRef.current?.focus();
  }

  return (
    <div ref={boxRef} className={cn("relative", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => !o);
          setActive(Math.max(0, shown.findIndex((o) => o.value === value)));
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 text-start text-sm shadow-xs transition hover:border-zinc-300 focus:border-brand-700 focus:ring-4 focus:ring-brand-700/10 focus:outline-none disabled:bg-zinc-100 disabled:text-zinc-400 group-data-[invalid]/field:border-red-400"
      >
        <span className={cn("truncate", selected ? "text-zinc-900" : "text-zinc-400")}>
          {selected ? (
            <>
              {selected.label}
              {selected.hint ? <span className="text-zinc-400"> · {selected.hint}</span> : null}
            </>
          ) : (
            (placeholder ?? m.common.select)
          )}
        </span>
        <svg aria-hidden viewBox="0 0 20 20" className="size-4 shrink-0 text-zinc-400">
          <path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div ref={popRef} className={cn("absolute inset-x-0 z-40 flex min-w-72", up ? "bottom-full mb-2 flex-col-reverse" : "top-full mt-2 flex-col", " overflow-hidden rounded-2xl bg-white shadow-[0_12px_40px_-8px_rgba(11,21,34,.25)] ring-1 ring-zinc-200")}>
          <div className="border-b border-zinc-100 p-2">
            <input
              autoFocus
              value={q}
              placeholder={m.common.searchList}
              aria-label={m.common.searchList}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, shown.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (shown[active]) pick(shown[active].value);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setOpen(false);
                  buttonRef.current?.focus();
                }
              }}
              className="h-9 w-full rounded-lg border border-zinc-200 px-3 text-sm outline-none focus:border-brand-700 focus:ring-4 focus:ring-brand-700/10"
            />
          </div>
          <ul ref={listRef} role="listbox" className="max-h-64 overflow-y-auto py-1">
            {selected && !required ? (
              <li>
                <button type="button" onClick={() => pick("")} className="w-full px-3 py-1.5 text-start text-xs text-zinc-500 hover:bg-zinc-50">
                  {m.common.clearChoice}
                </button>
              </li>
            ) : null}
            {shown.map((o, i) => (
              <li key={o.value} role="option" aria-selected={o.value === value} data-i={i}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o.value)}
                  className={cn("flex w-full items-baseline justify-between gap-3 px-3 py-1.5 text-start text-sm", i === active && "bg-brand-50", o.value === value && "font-medium")}
                >
                  <span className="truncate text-zinc-800">{o.label}</span>
                  {o.hint ? <span className="shrink-0 truncate text-xs text-zinc-500">{o.hint}</span> : null}
                </button>
              </li>
            ))}
            {shown.length === 0 ? <li className="px-3 py-3 text-sm text-zinc-500">{m.common.noMatch}</li> : null}
          </ul>
          {found.length > SHOWN ? (
            <div className="border-t border-zinc-100 px-3 py-1.5 text-xs text-zinc-500">{m.common.moreMatches.replace("{n}", String(found.length - SHOWN))}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** SearchSelect with a label and validation message, like SelectField. */
export function SearchSelectField({
  name,
  label,
  hint,
  required,
  fieldClassName,
  ...rest
}: Omit<Parameters<typeof SearchSelect>[0], "id" | "name"> & { name: string; label: React.ReactNode; hint?: React.ReactNode; fieldClassName?: string }) {
  return (
    <Field name={name} label={label} hint={hint} required={required} className={fieldClassName}>
      {(id) => <SearchSelect id={id} name={name} required={required} {...rest} />}
    </Field>
  );
}
