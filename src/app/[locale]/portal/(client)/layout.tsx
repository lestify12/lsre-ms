import { Suspense } from "react";
import { portalSignOutAction } from "@/actions/portal";
import { getI18n } from "@/i18n/server";
import { requireClient } from "@/lib/auth/client-session";
import { PortalShell } from "../portal-shell";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const { locale, m } = await getI18n();
  return (
    <PortalShell
      locale={locale}
      m={m}
      switchPath="/portal"
      account={
        <Suspense fallback={null}>
          <Account />
        </Suspense>
      }
    >
      {children}
    </PortalShell>
  );
}

async function Account() {
  const client = await requireClient();
  const { locale, m } = await getI18n();
  return (
    <span className="flex items-center gap-3">
      <span className="hidden text-slate-700 sm:inline">{client.fullName}</span>
      <form action={portalSignOutAction}>
        <input type="hidden" name="locale" value={locale} />
        <button type="submit" className="text-slate-600 hover:text-slate-900 hover:underline">
          {m.nav.signOut}
        </button>
      </form>
    </span>
  );
}
