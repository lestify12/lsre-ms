"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { sendChatTemplateAction } from "@/actions/social";
import { ActionForm, SelectField, TextField } from "@/components/form";

/** Keeps the open chat current: reloads it every few seconds while the tab is visible. */
export function ChatRefresher({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export type TemplateOption = { name: string; language: string; body: string; params: number };

/** Choose an approved template and fill in its fields ({{1}}, {{2}}, ...). */
export function TemplateForm({
  conversationId,
  templates,
  defaults,
  labels,
}: {
  conversationId: string;
  templates: TemplateOption[];
  defaults: string[];
  labels: { template: string; choose: string; field: string; send: string };
}) {
  const [key, setKey] = useState(templates.length === 1 ? `${templates[0].name}|${templates[0].language}` : "");
  const tpl = templates.find((t) => `${t.name}|${t.language}` === key);
  return (
    <ActionForm action={sendChatTemplateAction} submitLabel={labels.send} resetOnSuccess>
      <input type="hidden" name="conversationId" value={conversationId} />
      <SelectField
        name="template"
        label={labels.template}
        placeholder={labels.choose}
        value={key}
        onChange={(e) => setKey(e.target.value)}
        options={templates.map((t) => ({ value: `${t.name}|${t.language}`, label: `${t.name} (${t.language})` }))}
      />
      {tpl ? <p className="rounded-md bg-zinc-50 p-2 text-sm whitespace-pre-line text-zinc-700">{tpl.body}</p> : null}
      {tpl
        ? Array.from({ length: Math.min(tpl.params, 5) }, (_, i) => (
            <TextField key={`${key}:${i}`} name={`p${i + 1}`} label={labels.field.replace("{n}", String(i + 1))} defaultValue={defaults[i] ?? ""} />
          ))
        : null}
    </ActionForm>
  );
}

type QuickListingOption = { id: string; label: string; sub: string; match: boolean; text: string };

/**
 * Buttons above the message box that fill it with a ready-written message: the agent's next free viewing times, or a
 * listing's details and link. Nothing is sent until the agent presses Send, so they can edit it first.
 */
export function QuickReplies({
  slotsText,
  listings,
  labels,
}: {
  slotsText: string | null;
  listings: QuickListingOption[];
  labels: { slots: string; noSlots: string; listing: string; search: string; none: string; match: string; close: string };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  function insert(text: string) {
    const box = ref.current?.closest("footer")?.querySelector<HTMLTextAreaElement>("textarea[name=body]");
    if (!box) return;
    box.value = box.value.trim() ? `${box.value.trimEnd()}\n\n${text}` : text;
    box.rows = Math.min(10, Math.max(3, box.value.split("\n").length));
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
    setOpen(false);
  }

  const term = q.trim().toLowerCase();
  const shown = listings.filter((l) => !term || `${l.label} ${l.sub}`.toLowerCase().includes(term)).slice(0, 30);
  const btn = "inline-flex h-7 items-center rounded-full border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 disabled:opacity-50";

  return (
    <div ref={ref} className="relative flex flex-wrap gap-1.5">
      <button type="button" className={btn} disabled={!slotsText} title={slotsText ? undefined : labels.noSlots} onClick={() => slotsText && insert(slotsText)}>
        {labels.slots}
      </button>
      <button type="button" className={btn} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {labels.listing}
      </button>
      {open ? (
        <div className="absolute bottom-full z-20 mb-2 w-[min(26rem,calc(100vw-3rem))] overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg end-0">
          <div className="flex items-center gap-2 border-b border-zinc-100 p-2">
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={labels.search}
              aria-label={labels.search}
              className="h-8 flex-1 rounded-md border border-zinc-200 px-2.5 text-sm focus:border-brand-600 focus:outline-none"
            />
            <button type="button" onClick={() => setOpen(false)} className="px-2 text-xs text-zinc-500 hover:text-zinc-900">
              {labels.close}
            </button>
          </div>
          {shown.length === 0 ? (
            <p className="p-4 text-sm text-zinc-500">{labels.none}</p>
          ) : (
            <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto">
              {shown.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => insert(l.text)} className="block w-full px-3 py-2.5 text-start hover:bg-zinc-50">
                    <span className="flex items-center gap-2 text-sm font-medium text-zinc-900">
                      <span className="truncate">{l.label}</span>
                      {l.match ? <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-px text-[10px] font-medium text-emerald-700">{labels.match}</span> : null}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">{l.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
