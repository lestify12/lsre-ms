"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui";
import type { Folder } from "@/lib/webmail/mailbox";
import { useMail } from "../mail-context";
import { Icon, ICON, ICONS } from "../ui";

/** "Move to" button with the list of folders (all but the one the emails are in). */
export function MoveMenu({ current, onMove, compact = false }: { current: string; onMove: (folder: Folder) => void; compact?: boolean }) {
  const { folders } = useMail();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const choices = folders.filter((f) => f.path !== current && f.role !== "drafts" && f.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        title="Move to"
        aria-label="Move to"
        aria-expanded={open}
        onClick={() => (setOpen((o) => !o), setFilter(""))}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md text-sm text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900",
          compact ? "w-8 justify-center" : "px-2.5",
        )}
      >
        <Icon d={ICON.move} />
        {compact ? null : <span className="hidden sm:inline">Move</span>}
      </button>
      {open ? (
        <div className="absolute end-0 top-full z-30 mt-1 w-60 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg">
          {folders.length > 8 ? (
            <input
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find a folder"
              className="mb-1 h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-sm outline-none focus:border-zinc-400"
            />
          ) : null}
          <ul className="max-h-72 overflow-y-auto">
            {choices.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onMove(f);
                  }}
                  style={{ paddingInlineStart: `${0.5 + f.depth * 0.75}rem` }}
                  className="flex h-8 w-full items-center gap-2 rounded-md pe-2 text-start text-sm text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <Icon d={ICONS[f.role ?? "other"]} />
                  <span className="truncate">{f.name}</span>
                </button>
              </li>
            ))}
            {!choices.length ? <li className="px-2 py-2 text-sm text-zinc-500">No folders</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
