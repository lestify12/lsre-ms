"use client";

import { useState } from "react";
import { mailLogoutAction, switchMailAccountAction } from "@/actions/webmail";
import { useMail } from "../mail-context";
import { turnOffMailPush } from "../push-client";
import { cn } from "@/components/ui";
import { Icon, ICON } from "../ui";

/**
 * Signs out the mailbox in use (or, with `all`, every mailbox on this browser). First stops alerts for it on
 * this device, so the server forgets its stored password for it. When other mailboxes stay signed in, the
 * device keeps its alert subscription for them.
 */
export function SignOutForm({ className, children, all = false }: { className?: string; children: React.ReactNode; all?: boolean }) {
  const { base, accounts } = useMail();
  const last = all || accounts.length <= 1;
  return (
    <form
      className={className}
      action={async () => {
        await Promise.race([turnOffMailPush(last && base === "").catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
        await mailLogoutAction(all);
      }}
    >
      {children}
    </form>
  );
}

function initial(email: string) {
  return email.slice(0, 1).toUpperCase();
}

/**
 * The other mailboxes signed in on this browser, "Add another account", and Sign out. Switching reloads the
 * app in the chosen mailbox, so nothing of the previous one stays on screen.
 */
export function AccountSwitcher({ itemClass }: { itemClass?: string }) {
  const { base, accounts } = useMail();
  const [busy, setBusy] = useState<string | null>(null);
  const others = accounts.filter((a) => !a.active);
  const row = cn("flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-start text-sm text-zinc-700 hover:bg-zinc-100", itemClass);

  async function switchTo(email: string) {
    setBusy(email);
    const res = await switchMailAccountAction(email).catch(() => ({ ok: false }));
    // A full page load on purpose: the lists and folders kept in the browser belong to the previous mailbox.
    const to = res.ok ? `${base}/INBOX` : `${base}/login?add=1&email=${encodeURIComponent(email)}&error=expired`;
    window.location.assign(to);
  }

  return (
    <div className="space-y-0.5">
      {others.map((a) => (
        <button key={a.email} type="button" disabled={busy !== null} onClick={() => void switchTo(a.email)} className={row} title={`Switch to ${a.email}`}>
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-800">{initial(a.email)}</span>
          <span className="min-w-0 flex-1">
            {a.name ? <span className="block truncate text-sm text-zinc-900">{a.name}</span> : null}
            <span className="block truncate text-xs text-zinc-500">{busy === a.email ? "Switching…" : a.email}</span>
          </span>
        </button>
      ))}
      {accounts.length < 5 ? (
        <a href={`${base}/login?add=1`} className={row}>
          <span className="grid size-7 shrink-0 place-items-center rounded-full border border-dashed border-zinc-300 text-zinc-500">
            <Icon d={ICON.plus} className="size-3.5" />
          </span>
          Add another account
        </a>
      ) : null}
      <div className="my-1 border-t border-zinc-100" />
      <SignOutForm>
        <button className={row}>
          <Icon d={ICON.signOut} /> {accounts.length > 1 ? "Sign out of this account" : "Sign out"}
        </button>
      </SignOutForm>
      {accounts.length > 1 ? (
        <SignOutForm all>
          <button className={row}>
            <Icon d={ICON.signOut} /> Sign out of all accounts
          </button>
        </SignOutForm>
      ) : null}
    </div>
  );
}
