"use client";

import { useEffect, useId, useState } from "react";
import { useI18n } from "@/i18n/client";
import { useFormState } from "./form";
import { cn } from "./ui";

export type PickedContact = { id: string; fullName: string; primaryPhone: string | null; email: string | null };

/** Searchable contact selector. Submits the chosen contact id under `name`. */
export function ContactPicker({
  name,
  label,
  required,
  initial,
}: {
  name: string;
  label: string;
  required?: boolean;
  initial?: PickedContact | null;
}) {
  const { m } = useI18n();
  const { state } = useFormState();
  const id = useId();
  const [selected, setSelected] = useState<PickedContact | null>(initial ?? null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedContact[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search/contacts?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal });
        if (res.ok) setResults(await res.json());
      } catch {
        /* aborted */
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const errorKey = state.status === "error" ? state.fieldErrors?.[name] : undefined;

  return (
    <div className="relative min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {label}
        {required ? <span className="text-red-600"> *</span> : null}
      </label>
      <input type="hidden" name={name} value={selected?.id ?? ""} />
      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
          <span className="truncate">
            <span className="font-medium">{selected.fullName}</span>
            {selected.primaryPhone ? <span className="text-slate-500" dir="ltr"> · {selected.primaryPhone}</span> : null}
          </span>
          <button type="button" className="text-teal-700 hover:underline" onClick={() => setSelected(null)}>
            {m.common.change}
          </button>
        </div>
      ) : (
        <input
          id={id}
          type="search"
          autoComplete="off"
          value={query}
          placeholder={m.common.searchContacts}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          className={cn(
            "block w-full rounded-md border bg-white px-3 py-2 text-sm shadow-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600",
            errorKey ? "border-red-400" : "border-slate-300",
          )}
        />
      )}
      {open && !selected ? (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-slate-200 bg-white text-sm shadow-lg">
          {query.trim().length < 2 ? (
            <li className="px-3 py-2 text-slate-500">{m.common.typeToSearch}</li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2 text-slate-500">{m.common.noResults}</li>
          ) : (
            results.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-start hover:bg-teal-50"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setSelected(c);
                    setOpen(false);
                  }}
                >
                  <div className="font-medium">{c.fullName}</div>
                  <div className="text-xs text-slate-500" dir="ltr">
                    {[c.primaryPhone, c.email].filter(Boolean).join(" · ")}
                  </div>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
      {errorKey ? (
        <p className="mt-1 text-xs text-red-700" role="alert">
          {m.validation[errorKey as keyof typeof m.validation] ?? m.validation.invalid}
        </p>
      ) : null}
    </div>
  );
}
