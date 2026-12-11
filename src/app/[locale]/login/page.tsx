import { redirect } from "next/navigation";
import { Suspense } from "react";
import { configuredProviders, devLoginEnabled } from "@/auth";
import { Alert, buttonClass } from "@/components/ui";
import { devSignIn, signInWithProvider } from "@/lib/auth/actions";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { getI18n } from "@/i18n/server";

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
  const { error } = await searchParams;
  const devUsers = devLoginEnabled
    ? await getDb()
        .selectFrom("users")
        .select(["email", "fullName", "role"])
        .where("isActive", "=", true)
        .orderBy("role")
        .orderBy("fullName")
        .execute()
    : [];
  const none = !configuredProviders.microsoft && !configuredProviders.google && !configuredProviders.dev;

  return (
    <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-6 text-center">
        <div className="text-2xl font-semibold text-teal-800">{m.app.name}</div>
        <h1 className="mt-2 text-lg font-medium text-slate-900">{m.auth.signInTitle}</h1>
        <p className="text-sm text-slate-600">{m.auth.signInSubtitle}</p>
      </div>
      <div className="space-y-3">
        {error ? <Alert tone="red">{m.auth.accessDenied}</Alert> : null}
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
          <form action={devSignIn} className="space-y-2 border-t border-dashed border-slate-300 pt-4">
            <div className="text-sm font-medium text-slate-700">{m.auth.devLogin}</div>
            <p className="text-xs text-slate-500">{m.auth.devLoginHint}</p>
            <input type="hidden" name="locale" value={locale} />
            <select
              name="email"
              aria-label={m.auth.devLogin}
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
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
