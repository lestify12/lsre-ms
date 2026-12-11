import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requestLoginLinkAction } from "@/actions/portal";
import { ActionForm, TextField } from "@/components/form";
import { getI18n } from "@/i18n/server";
import { getCurrentClient } from "@/lib/auth/client-session";
import { LOGIN_LINK_MINUTES } from "@/lib/services/client-portal";
import { fmt } from "@/i18n/config";
import { PortalShell } from "../portal-shell";

export default async function PortalLoginPage() {
  const { locale, m } = await getI18n();
  return (
    <PortalShell locale={locale} m={m} switchPath="/portal/login">
      <Suspense fallback={<div className="mx-auto h-64 max-w-md animate-pulse rounded-lg bg-white shadow-sm" />}>
        <LoginForm />
      </Suspense>
    </PortalShell>
  );
}

async function LoginForm() {
  const { locale, m } = await getI18n();
  if (await getCurrentClient()) redirect(`/${locale}/portal`);
  return (
    <div className="mx-auto mt-8 max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">{m.portal.signInTitle}</h1>
      <p className="mt-1 mb-4 text-sm text-slate-600">{m.portal.signInHint}</p>
      <ActionForm
        action={requestLoginLinkAction}
        submitLabel={m.portal.sendLink}
        successMessage={fmt(m.portal.linkSent, { minutes: LOGIN_LINK_MINUTES })}
        resetOnSuccess
      >
        <input type="hidden" name="locale" value={locale} />
        <TextField name="email" type="email" label={m.portal.email} autoComplete="email" required />
      </ActionForm>
    </div>
  );
}
