"use client";

import { useId, useRef, useState } from "react";

type Suggestion = { name: string; address: string; source: "recent" | "colleague" | "contact" };

const SOURCE: Record<Suggestion["source"], string> = { recent: "", colleague: "Colleague", contact: "CRM contact" };

/** The text being typed: whatever follows the last comma or semicolon. */
function lastPart(value: string) {
  const i = Math.max(value.lastIndexOf(","), value.lastIndexOf(";"));
  return { head: i >= 0 ? value.slice(0, i + 1) : "", term: value.slice(i + 1).trim() };
}

/** An address box that suggests people while typing (people written to before, colleagues, CRM contacts). */
export function AddressInput({
  label,
  value,
  onChange,
  autoFocus,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  children?: React.ReactNode;
}) {
  const id = useId();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef(0);

  function lookUp(next: string) {
    if (timer.current) clearTimeout(timer.current);
    const { term } = lastPart(next);
    if (term.length < 2 || term.includes("<")) {
      setItems([]);
      return;
    }
    const n = ++asked.current;
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/webmail/suggest?q=${encodeURIComponent(term)}`).catch(() => null);
      const data = res && res.ok ? ((await res.json().catch(() => ({}))) as { items?: Suggestion[] }) : {};
      if (n !== asked.current) return;
      setItems(data.items ?? []);
      setActive(0);
    }, 180);
  }

  function choose(s: Suggestion) {
    const { head } = lastPart(value);
    const name = s.name.replace(/[",<>;]/g, "").trim();
    const entry = name ? `${name} <${s.address}>` : s.address;
    onChange(`${head ? `${head.trim()} ` : ""}${entry}, `);
    setItems([]);
  }

  return (
    <div className="relative">
      <label className="flex items-center gap-3">
        <span className="w-12 shrink-0 text-sm text-zinc-500">{label}</span>
        <input
          name={label.toLowerCase()}
          value={value}
          autoFocus={autoFocus}
          autoComplete="off"
          inputMode="email"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={id}
          aria-autocomplete="list"
          onChange={(e) => {
            onChange(e.target.value);
            lookUp(e.target.value);
          }}
          onBlur={() => setTimeout(() => setItems([]), 150)}
          onKeyDown={(e) => {
            if (!items.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => (a + 1) % items.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a - 1 + items.length) % items.length);
            } else if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              choose(items[active]);
            } else if (e.key === "Escape") {
              setItems([]);
            }
          }}
          className="block w-full min-w-0 bg-transparent py-2.5 text-sm outline-none placeholder:text-zinc-400"
        />
        {children}
      </label>
      {items.length ? (
        <ul id={id} role="listbox" className="absolute inset-x-0 top-full z-30 mt-px max-h-72 overflow-y-auto rounded-b-lg border border-zinc-200 bg-white py-1 shadow-lg md:left-14">
          {items.map((s, i) => (
            <li
              key={s.address}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-3 px-3 py-2 text-sm ${i === active ? "bg-zinc-100" : ""}`}
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-zinc-200 text-xs font-medium text-zinc-700">
                {(s.name || s.address).slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.name || s.address}</span>
                {s.name ? <span className="block truncate text-xs text-zinc-500">{s.address}</span> : null}
              </span>
              {SOURCE[s.source] ? <span className="shrink-0 text-xs text-zinc-400">{SOURCE[s.source]}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
