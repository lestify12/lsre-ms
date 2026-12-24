"use client";

import { useFormStatus } from "react-dom";
import { Icon } from "./icons";

/**
 * The sign-out button. Signing out waits on the server and then loads the sign-in page; on a phone that can take a
 * moment, so the tap answers at once: a spinner on the button and a "Signing out…" screen until the page changes.
 */
export function SignOutButton({ label, pendingLabel, dark = false }: { label: string; pendingLabel: string; dark?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        title={label}
        aria-label={label}
        className={
          dark
            ? "grid size-9 place-items-center rounded-lg text-white/55 hover:bg-white/10 hover:text-white disabled:opacity-70"
            : "grid size-9 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-70"
        }
      >
        {pending ? <span className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700" /> : <Icon name="logout" className="size-4" />}
      </button>
      {pending ? (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-white/80 backdrop-blur-sm" role="status" aria-live="polite">
          <div className="flex items-center gap-3 text-sm font-medium text-zinc-700">
            <span className="size-5 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-800" />
            {pendingLabel}
          </div>
        </div>
      ) : null}
    </>
  );
}
