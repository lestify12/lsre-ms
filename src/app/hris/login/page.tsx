import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { configuredProviders, devLoginEnabled } from "@/auth";
import { hrisCodeSignIn, hrisDevSignIn, hrisRequestCode } from "@/actions/hris-auth";
import { PendingButton } from "@/components/pending-button";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/hris/request";
import { EMAIL_CODE_MINUTES } from "@/lib/services/staff-login";
import { primaryButton, secondaryButton } from "../ui";

export const metadata = { title: "Sign in" };

/** HRIS sign-in: the same accounts as the CRM (email code), or straight through from a CRM that is signed in. */
export default function HrisLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <div className="hr-gradient flex min-h-screen flex-col items-center justify-center gap-8 p-4">
      <Image src="/brand/logo-light.png" alt="Luxe Signature Real Estate" width={900} height={590} className="h-auto w-48 motion-safe:animate-rise-in sm:w-56" priority />
      <Suspense fallback={<div className="h-80 w-full max-w-sm animate-pulse rounded-[1.25rem] bg-white/90" />}>
        <Panel searchParams={searchParams} />
      </Suspense>
      <p className="text-xs text-blue-100/70">HRIS Portal · Luxe Signature Real Estate</p>
    </div>
  );
}

const input = "block w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 focus:outline-none";

async function Panel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (await getCurrentUser()) redirect("/");
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const error = one(params.error);
  const email = one(params.email).slice(0, 200);
  const codeStep = configuredProviders.emailCode && one(params.step) === "code" && email.includes("@");
  const crm = await appOrigin("crm");
  const devUsers = devLoginEnabled
    ? await getDb().selectFrom("users").select(["email", "fullName", "role"]).where("isActive", "=", true).orderBy("role").orderBy("fullName").execute()
    : [];

  return (
    <div className="w-full max-w-sm rounded-[1.25rem] bg-white p-6 shadow-2xl shadow-blue-950/30 motion-safe:animate-pop-in">
      <div className="mb-5 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Sign in to HRIS</h1>
        <p className="text-sm text-slate-500">Use your LSRE account.</p>
      </div>
      <div className="space-y-3">
        {error === "code" ? (
          <Note tone="red">That code didn&apos;t work or has expired. Try again or send a new one.</Note>
        ) : error === "sso" ? (
          <Note tone="red">That sign-in link has expired. Please try again.</Note>
        ) : error === "email" ? (
          <Note tone="red">Please enter a valid work email.</Note>
        ) : error ? (
          <Note tone="red">You don&apos;t have access. Ask HR to set up your account.</Note>
        ) : null}

        {codeStep ? (
          <>
            {one(params.resent) ? <Note tone="green">A new code is on its way.</Note> : <Note tone="green">If {email} has an account, a code is on its way. It works for {EMAIL_CODE_MINUTES} minutes.</Note>}
            <form action={hrisCodeSignIn} className="space-y-2">
              <input type="hidden" name="email" value={email} />
              <label htmlFor="code" className="text-sm font-medium text-slate-700">
                Code from the email
              </label>
              <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus className={`${input} text-center font-mono text-lg tracking-[0.4em]`} />
              <label className="flex items-center gap-2.5 py-1 text-sm text-slate-600">
                <input type="checkbox" name="remember" value="1" defaultChecked className="size-4 rounded border-slate-300 accent-blue-600" />
                Keep me signed in
              </label>
              <PendingButton className={`${primaryButton} w-full`} label="Sign in" pendingLabel="Checking…" />
            </form>
            <div className="flex items-center justify-between text-sm">
              <Link href="/login" className="text-slate-500 underline hover:text-slate-800">
                Use another email
              </Link>
              <form action={hrisRequestCode}>
                <input type="hidden" name="email" value={email} />
                <input type="hidden" name="resend" value="1" />
                <PendingButton className="text-blue-700 underline" label="Send a new code" pendingLabel="Sending…" />
              </form>
            </div>
          </>
        ) : (
          <>
            {crm ? (
              <a href={`${crm}/api/hris/sso`} className={`${primaryButton} w-full`}>
                Continue with LSRE CRM
              </a>
            ) : null}
            {configuredProviders.emailCode ? (
              <>
                {crm ? <Divider /> : null}
                <form action={hrisRequestCode} className="space-y-2">
                  <label htmlFor="email" className="text-sm font-medium text-slate-700">
                    Work email
                  </label>
                  <input id="email" name="email" type="email" autoComplete="email" required className={input} />
                  <PendingButton className={`${crm ? secondaryButton : primaryButton} w-full`} label="Email me a sign-in code" pendingLabel="Sending…" />
                </form>
              </>
            ) : null}
            {devUsers.length ? (
              <form action={hrisDevSignIn} className="space-y-2 border-t border-dashed border-slate-200 pt-3">
                <p className="text-xs font-medium text-amber-700">Development sign-in</p>
                <select name="email" className={input} defaultValue={devUsers[0]?.email}>
                  {devUsers.map((u) => (
                    <option key={u.email} value={u.email}>
                      {u.fullName} ({u.role})
                    </option>
                  ))}
                </select>
                <PendingButton className={`${secondaryButton} w-full`} label="Sign in" pendingLabel="Signing in…" />
              </form>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function Divider() {
  return (
    <div className="flex items-center gap-3 py-1 text-xs text-slate-400">
      <span className="h-px flex-1 bg-slate-200" />
      or
      <span className="h-px flex-1 bg-slate-200" />
    </div>
  );
}

function Note({ tone, children }: { tone: "red" | "green"; children: React.ReactNode }) {
  return <p className={`rounded-xl px-3 py-2 text-sm ${tone === "red" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{children}</p>;
}
