import Image from "next/image";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { configuredProviders, devLoginEnabled } from "@/auth";
import { PendingButton } from "@/components/pending-button";
import { Alert, buttonClass } from "@/components/ui";
import { devSignIn, emailCodeSignIn, requestEmailCode, signInWithProvider } from "@/lib/auth/actions";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { getI18n } from "@/i18n/server";
import { fmt } from "@/i18n/config";
import { EMAIL_CODE_MINUTES } from "@/lib/services/staff-login";

export default function LoginPage({ searchParams }: PageProps<"/[locale]/login">) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Suspense fallback={<div className="h-80 w-full max-w-sm animate-pulse rounded-lg bg-white shadow-sm" />}>
        <LoginPanel searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginPanel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale, m } = await getI18n();
  if (await getCurrentUser()) redirect(`/${locale}`);
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const error = one(params.error);
  const codeEmail = one(params.email).slice(0, 200);
  const codeStep = configuredProviders.emailCode && one(params.step) === "code" && codeEmail.includes("@");
  const devUsers = devLoginEnabled
    ? await getDb()
        .selectFrom("users")
        .select(["email", "fullName", "role"])
        .where("isActive", "=", true)
        .orderBy("role")
        .orderBy("fullName")
        .execute()
    : [];
  const none =
    !configuredProviders.microsoft && !configuredProviders.google && !configuredProviders.emailCode && !configuredProviders.dev;
  const inputClass = "block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm";

  if (codeStep) {
    return (
      <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-6 shadow-sm motion-safe:animate-pop-in">
        <div className="mb-6 text-center">
          <BrandMark />
          <h1 className="text-lg font-medium text-zinc-900">{m.auth.signInTitle}</h1>
        </div>
        <div className="stagger-in space-y-3">
          {error === "code" ? (
            <Alert tone="red">{m.auth.codeInvalid}</Alert>
          ) : one(params.resent) ? (
            <Alert tone="green">{m.auth.codeResent}</Alert>
          ) : (
            <Alert tone="green">{fmt(m.auth.codeSent, { email: codeEmail, minutes: EMAIL_CODE_MINUTES })}</Alert>
          )}
          <form action={emailCodeSignIn} className="space-y-2">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="email" value={codeEmail} />
            <label htmlFor="code" className="text-sm font-medium text-zinc-700">
              {m.auth.codeLabel}
            </label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              required
              autoFocus
              dir="ltr"
              className={`${inputClass} text-center font-mono text-lg tracking-[0.4em]`}
            />
            <label className="flex items-center gap-2.5 py-1 text-sm text-zinc-700">
              <input type="checkbox" name="remember" value="1" defaultChecked className="size-4 rounded border-zinc-300 accent-zinc-900" />
              {m.auth.keepSignedIn}
            </label>
            <PendingButton className={`${buttonClass("primary")} w-full`} label={m.auth.verifyCode} pendingLabel={m.auth.working} />
          </form>
          <div className="flex items-center justify-between gap-2 text-sm">
            <a href={`/${locale}/login`} className="text-zinc-600 underline hover:text-zinc-900">
              {m.auth.otherEmail}
            </a>
            <form action={requestEmailCode}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="email" value={codeEmail} />
              <input type="hidden" name="resend" value="1" />
              <PendingButton className="text-brand-700 underline hover:text-brand-900" label={m.auth.resendCode} pendingLabel={m.auth.sending} />
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-6 shadow-sm motion-safe:animate-pop-in">
      <div className="mb-6 text-center">
        <BrandMark />
        <h1 className="text-lg font-medium text-zinc-900">{m.auth.signInTitle}</h1>
        <p className="text-sm text-zinc-600">{m.auth.signInSubtitle}</p>
      </div>
      <div className="stagger-in space-y-3">
        {error === "email" ? (
          <Alert tone="red">{m.auth.emailInvalid}</Alert>
        ) : error ? (
          <Alert tone="red">{m.auth.accessDenied}</Alert>
        ) : null}
        {configuredProviders.emailCode ? (
          <form action={requestEmailCode} className="space-y-2">
            <input type="hidden" name="locale" value={locale} />
            <label htmlFor="email" className="text-sm font-medium text-zinc-700">
              {m.auth.workEmail}
            </label>
            <input id="email" name="email" type="email" autoComplete="email" required dir="ltr" className={inputClass} />
            <PendingButton className={`${buttonClass("primary")} w-full`} label={m.auth.sendCode} pendingLabel={m.auth.sending} />
          </form>
        ) : null}
        {configuredProviders.emailCode && (configuredProviders.microsoft || configuredProviders.google) ? (
          <div className="text-center text-xs text-zinc-500">{m.auth.or}</div>
        ) : null}
        {none ? <Alert tone="amber">{m.auth.noProviders}</Alert> : null}
        {configuredProviders.microsoft ? (
          <form action={signInWithProvider}>
            <input type="hidden" name="provider" value="microsoft-entra-id" />
            <input type="hidden" name="locale" value={locale} />
            <button className={`${buttonClass("primary")} w-full`}>{m.auth.withMicrosoft}</button>
          </form>
        ) : null}
        {configuredProviders.google ? (
          <form action={signInWithProvider}>
            <input type="hidden" name="provider" value="google" />
            <input type="hidden" name="locale" value={locale} />
            <button className={`${buttonClass("secondary")} w-full`}>{m.auth.withGoogle}</button>
          </form>
        ) : null}
        {devLoginEnabled ? (
          <form action={devSignIn} className="space-y-2 border-t border-dashed border-zinc-300 pt-4">
            <div className="text-sm font-medium text-zinc-700">{m.auth.devLogin}</div>
            <p className="text-xs text-zinc-500">{m.auth.devLoginHint}</p>
            <input type="hidden" name="locale" value={locale} />
            <select
              name="email"
              aria-label={m.auth.devLogin}
              className="block w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
            >
              {devUsers.map((u) => (
                <option key={u.email} value={u.email}>
                  {u.fullName} ({m.enums.userRole[u.role]})
                </option>
              ))}
            </select>
            <button className={`${buttonClass("secondary")} w-full`}>{m.auth.devLoginButton}</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

/** The LS app icon above the sign-in card's title. */
function BrandMark() {
  return (
    <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-brand-700">
      <Image src="/brand/ls-light.png" alt="" width={482} height={498} className="h-7 w-auto" priority />
    </span>
  );
}
