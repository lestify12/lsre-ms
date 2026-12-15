"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect } from "react";
import { mailLogoutAction } from "@/actions/webmail";
import { cn } from "@/components/ui";
import { useMail } from "../mail-context";
import { decodeFolder, Icon, ICON, ICONS, listHref } from "../ui";

function FolderLinks({ onPick }: { onPick?: () => void }) {
  const { base, folders } = useMail();
  const params = useParams<{ folder?: string }>();
  const current = params.folder ? decodeFolder(params.folder) : null;
  return (
    <nav aria-label="Folders" className="space-y-0.5">
      {folders.map((f) => {
        const active = f.path === current;
        return (
          <Link
            key={f.path}
            href={listHref(base, f.path)}
            onClick={onPick}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm",
              active ? "bg-zinc-200/70 font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
            )}
          >
            <Icon d={ICONS[f.role ?? "other"]} />
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            {f.unseen > 0 && f.role !== "sent" && f.role !== "trash" && f.role !== "drafts" ? (
              <span className="text-xs font-semibold tabular-nums text-zinc-900">{f.unseen}</span>
            ) : null}
          </Link>
        );
      })}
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
      <form action={mailLogoutAction} className={cn("pt-3", !drawer && "hidden")}>
        <button className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900">
          <Icon d={ICON.signOut} /> Sign out
        </button>
      </form>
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
