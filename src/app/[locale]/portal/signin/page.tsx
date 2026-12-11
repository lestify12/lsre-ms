import Link from "next/link";
import { Suspense } from "react";
import { portalSignInAction } from "@/actions/portal";
import { ActionForm } from "@/components/form";
import { Alert } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { loginTokenIsValid } from "@/lib/services/client-portal";
import { PortalShell } from "../portal-shell";

/**
 * The emailed link opens this page. Signing in takes a button press, because mail scanners open links
 * automatically and would otherwise use up the single-use link.
 */
export default async function PortalSignInPage({ searchParams }: PageProps<"/[locale]/portal/signin">) {
  const { locale, m } = await getI18n();
  return (
    <PortalShell locale={locale} m={m} switchPath="/portal/login">
      <Suspense fallback={<div className="mx-auto h-48 max-w-md animate-pulse rounded-lg bg-white shadow-sm" />}>
        <SignIn searchParams={searchParams} />
      </Suspense>
    </PortalShell>
  );
}

async function SignIn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale, m } = await getI18n();
  const { token } = await searchParams;
  const valid = typeof token === "string" && token.length > 20 && (await loginTokenIsValid(token));
  return (
    <div className="mx-auto mt-8 max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="mb-4 text-lg font-semibold text-slate-900">{m.portal.signInTitle}</h1>
      {valid ? (
        <ActionForm action={portalSignInAction} submitLabel={m.portal.continue}>
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="locale" value={locale} />
          <p className="text-sm text-slate-600">{m.portal.continueHint}</p>
        </ActionForm>
      ) : (
        <div className="space-y-3">
          <Alert tone="amber">{m.errors.portal_link_invalid}</Alert>
          <Link href={`/${locale}/portal/login`} className="text-sm font-medium text-teal-700 hover:underline">
            {m.portal.requestNewLink}
          </Link>
        </div>
      )}
    </div>
  );
}
