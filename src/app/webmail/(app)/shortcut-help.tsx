"use client";

import { useEffect } from "react";

const KEYS: [string, string][] = [
  ["j / ↓", "Next email"],
  ["k / ↑", "Previous email"],
  ["x", "Tick the open email"],
  ["r", "Reply"],
  ["a", "Reply all"],
  ["f", "Forward"],
  ["# / Delete", "Delete"],
  ["e", "Archive"],
  ["u", "Mark read / unread"],
  ["s", "Flag / remove flag"],
  ["c", "New email"],
  ["/", "Search"],
  ["Esc", "Clear ticks, or close the email"],
  ["Ctrl + Enter", "Send (while writing)"],
  ["?", "This list"],
];

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Keyboard shortcuts</h2>
          <button type="button" onClick={onClose} className="text-xs text-zinc-500 hover:text-zinc-900">
            Close
          </button>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {KEYS.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 font-mono text-xs">{k}</kbd>
              </dt>
              <dd className="text-zinc-700">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
