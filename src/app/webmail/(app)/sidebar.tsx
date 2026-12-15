"use client";

import { SignOutForm } from "./sign-out";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createFolderAction, deleteFolderAction, renameFolderAction } from "@/actions/webmail";
import { cn } from "@/components/ui";
import type { Folder } from "@/lib/webmail/mailbox";
import { useMail } from "../mail-context";
import { decodeFolder, Icon, ICON, ICONS, listHref } from "../ui";

const FOLDER_ERRORS: Record<string, string> = {
  bad_name: "Use letters, numbers and spaces (no dots or slashes).",
  exists: "There is already a folder with that name.",
  expired: "You were signed out.",
  failed: "That didn't work. Try again.",
};

function NameField({ initial, onSave, onCancel }: { initial: string; onSave: (name: string) => Promise<string | null>; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="px-1 py-1"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!value.trim()) return onCancel();
        setBusy(true);
        const err = await onSave(value.trim());
        setBusy(false);
        if (err) setError(FOLDER_ERRORS[err] ?? FOLDER_ERRORS.failed);
      }}
    >
      <input
        autoFocus
        value={value}
        disabled={busy}
        maxLength={60}
        onChange={(e) => (setValue(e.target.value), setError(null))}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onBlur={() => !busy && !value.trim() && onCancel()}
        placeholder="Folder name"
        aria-label="Folder name"
        className="h-8 w-full rounded-md border border-zinc-300 bg-white px-2 text-sm outline-none focus:border-zinc-500"
      />
      {error ? <p className="mt-1 text-xs text-rose-700">{error}</p> : <p className="mt-1 text-xs text-zinc-500">Enter to save, Esc to cancel</p>}
    </form>
  );
}

function FolderLinks({ onPick }: { onPick?: () => void }) {
  const { base, folders, refreshFolders } = useMail();
  const params = useParams<{ folder?: string }>();
  const router = useRouter();
  const current = params.folder ? decodeFolder(params.folder) : null;
  const [editing, setEditing] = useState<string | null>(null); // a folder's path, or "+" for a new one
  const [menu, setMenu] = useState<string | null>(null);
  const hasCustom = folders.some((f) => f.custom);

  async function remove(f: Folder) {
    setMenu(null);
    if (!window.confirm(`Delete the folder “${f.name}”? Its emails go to Trash.`)) return;
    const res = await deleteFolderAction(f.path);
    if (!res.ok) return window.alert(FOLDER_ERRORS[res.error] ?? FOLDER_ERRORS.failed);
    await refreshFolders();
    if (current === f.path) router.push(listHref(base, "INBOX"));
  }

  return (
    <nav aria-label="Folders" className="space-y-0.5">
      {folders.map((f, i) => {
        const active = f.path === current;
        const firstCustom = f.custom && !folders[i - 1]?.custom;
        if (editing === f.path) {
          return (
            <NameField
              key={f.path}
              initial={f.name}
              onCancel={() => setEditing(null)}
              onSave={async (name) => {
                const res = await renameFolderAction(f.path, name);
                if (!res.ok) return res.error;
                setEditing(null);
                await refreshFolders();
                if (current === f.path) router.push(listHref(base, res.path));
                return null;
              }}
            />
          );
        }
        return (
          <div key={f.path}>
            {firstCustom ? <div className="px-2.5 pt-4 pb-1 text-xs font-semibold text-zinc-500">Folders</div> : null}
            <div className="group relative">
              <Link
                href={listHref(base, f.path)}
                onClick={onPick}
                aria-current={active ? "page" : undefined}
                style={f.depth ? { paddingInlineStart: `${0.625 + f.depth * 0.875}rem` } : undefined}
                className={cn(
                  "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm",
                  active ? "bg-zinc-200/70 font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
                )}
              >
                <Icon d={ICONS[f.role ?? "other"]} />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                {f.unseen > 0 && f.role !== "sent" && f.role !== "trash" && f.role !== "drafts" ? (
                  <span className={cn("text-xs font-semibold tabular-nums text-zinc-900", f.custom && "group-hover:invisible")}>{f.unseen}</span>
                ) : null}
              </Link>
              {f.custom ? (
                <button
                  type="button"
                  aria-label={`Folder options for ${f.name}`}
                  aria-expanded={menu === f.path}
                  onClick={() => setMenu(menu === f.path ? null : f.path)}
                  className={cn(
                    "absolute end-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900",
                    menu === f.path ? "grid" : "hidden group-hover:grid max-lg:grid",
                  )}
                >
                  <Icon d={ICON.more} />
                </button>
              ) : null}
              {menu === f.path ? (
                <div className="absolute end-1 top-full z-30 mt-1 w-36 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg">
                  <button type="button" onClick={() => (setMenu(null), setEditing(f.path))} className="flex h-8 w-full items-center rounded-md px-2 text-sm hover:bg-zinc-100">
                    Rename
                  </button>
                  <button type="button" onClick={() => void remove(f)} className="flex h-8 w-full items-center rounded-md px-2 text-sm text-rose-700 hover:bg-zinc-100">
                    Delete
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
      {!hasCustom && editing !== "+" ? <div className="px-2.5 pt-4 pb-1 text-xs font-semibold text-zinc-500">Folders</div> : null}
      {editing === "+" ? (
        <NameField
          initial=""
          onCancel={() => setEditing(null)}
          onSave={async (name) => {
            const res = await createFolderAction(name);
            if (!res.ok) return res.error;
            setEditing(null);
            await refreshFolders();
            return null;
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing("+")}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <Icon d={ICON.plus} /> New folder
        </button>
      )}
    </nav>
  );
}

/** `drawer`: the slide-in menu on phones and tablets, which also shows the account and Sign out. */
function SidebarBody({ onPick, drawer = false }: { onPick?: () => void; drawer?: boolean }) {
  const { base, email } = useMail();
  return (
    <>
      <div className={cn("px-2.5 pt-1 pb-4", !drawer && "hidden")}>
        <div className="text-base font-semibold">Mail</div>
        <div className="truncate text-xs text-zinc-500" title={email}>
          {email}
        </div>
      </div>
      <Link
        href={`${base}/compose`}
        onClick={onPick}
        className="mb-4 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-zinc-900 text-sm font-medium text-white shadow-sm hover:bg-black"
      >
        <Icon d={ICON.compose} /> New email
      </Link>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <FolderLinks onPick={onPick} />
      </div>
      <Link
        href={`${base}/settings`}
        onClick={onPick}
        className="mt-2 flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
      >
        <Icon d={ICON.settings} /> Settings
      </Link>
      <SignOutForm className={cn("pt-3", !drawer && "hidden")}>
        <button className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900">
          <Icon d={ICON.signOut} /> Sign out
        </button>
      </SignOutForm>
    </>
  );
}

/** The folder column: always shown on wide screens, a slide-in menu on phones and tablets. */
export function Sidebar() {
  const { menuOpen, setMenuOpen } = useMail();
  const pathname = usePathname();
  useEffect(() => setMenuOpen(false), [pathname, setMenuOpen]);
  return (
    <>
      <aside className="hidden w-56 shrink-0 flex-col border-e border-zinc-200 bg-zinc-50 p-3 pt-4 lg:flex">
        <SidebarBody />
      </aside>
      {menuOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Folders">
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/30" onClick={() => setMenuOpen(false)} />
          <aside
            className="absolute inset-y-0 start-0 flex w-72 max-w-[85vw] flex-col bg-zinc-50 p-3 shadow-xl"
            style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))", paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          >
            <SidebarBody drawer onPick={() => setMenuOpen(false)} />
          </aside>
        </div>
      ) : null}
    </>
  );
}
