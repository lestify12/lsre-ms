import { redirect } from "next/navigation";
import { Suspense } from "react";
import { mailLoginAction } from "@/actions/webmail";
import { PendingButton } from "@/components/pending-button";
import { buttonClass } from "@/components/ui";
import { webmailConfig } from "@/lib/webmail/config";
import { getMailAccounts, getMailSession, mailBase } from "@/lib/webmail/session";
import { Notice } from "../ui";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  invalid: "That email address or password is wrong.",
  not_allowed: "Only company email addresses can sign in here.",
  locked: "Too many wrong passwords. Wait 15 minutes, then try again.",
  unavailable: "The mail server didn't answer. Try again in a minute.",
  expired: "Your session has ended. Sign in again.",
};

export default function MailLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-zinc-50 p-4">
      <Suspense fallback={<div className="h-96 w-full max-w-sm animate-pulse rounded-2xl bg-white shadow-sm" />}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginForm({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const base = await mailBase();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  // "add": signing in one more mailbox next to those already signed in on this browser.
  const adding = one(params.add) === "1" && (await getMailAccounts()).length > 0;
  // "expired": the saved password no longer works (changed in cPanel), so show the form instead of the inbox.
  if (!adding && params.error !== "expired" && (await getMailSession())) redirect(`${base}/INBOX`);
  const error = ERRORS[one(params.error)];
  const domain = webmailConfig().domain;
  return (
    <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm motion-safe:animate-pop-in sm:p-8">
      <div className="stagger-in mb-6 flex flex-col items-center text-center">
        <div className="mb-3 grid size-12 place-items-center rounded-xl bg-zinc-900 text-white">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-6" aria-hidden>
            <path d="M4 6h16v12H4zM4 7l8 6 8-6" />
          </svg>
        </div>
        <h1 className="text-lg font-semibold">{adding ? "Add another account" : "Sign in to Mail"}</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {adding ? "Sign in to one more company mailbox. You can switch between them from the account menu." : "Use your company email address and its password."}
        </p>
      </div>
      <form action={mailLoginAction} className="stagger-in space-y-4">
        {error ? <Notice tone="red">{error}</Notice> : null}
        {adding ? <input type="hidden" name="add" value="1" /> : null}
        <div className="space-y-1.5">
          <label htmlFor="email" className="text-sm font-medium text-zinc-700">
            Email address
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            defaultValue={adding && !params.error ? "" : one(params.email).slice(0, 200)}
            placeholder={domain ? `name@${domain}` : "name@company.com"}
            className="block h-11 w-full rounded-lg border border-zinc-300 px-3 text-sm outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="password" className="text-sm font-medium text-zinc-700">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="block h-11 w-full rounded-lg border border-zinc-300 px-3 text-sm outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
          />
        </div>
        <label className="flex items-center gap-2.5 text-sm text-zinc-700">
          <input type="checkbox" name="remember" value="1" defaultChecked className="size-4 rounded border-zinc-300 accent-zinc-900" />
          Keep me signed in on this device
        </label>
        <PendingButton className={`${buttonClass("primary")} h-11 w-full`} label="Sign in" pendingLabel="Signing in…" />
      </form>
      {adding ? (
        <p className="mt-4 text-center text-sm">
          <a href={`${base}/INBOX`} className="font-medium text-zinc-900 underline-offset-2 hover:underline">
            Back to your inbox
          </a>
        </p>
      ) : null}
      <p className="mt-5 text-center text-xs leading-5 text-zinc-500">
        Forgot your password? Contact IT support to reset your password.
      </p>
    </div>
  );
}
