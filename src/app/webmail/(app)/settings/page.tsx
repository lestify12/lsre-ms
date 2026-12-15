import { Suspense } from "react";
import { requireMailSession } from "@/lib/webmail/session";
import { getMailSettings } from "@/lib/webmail/settings";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-zinc-50/60">
      <Suspense fallback={<div className="m-6 h-96 animate-pulse rounded-xl bg-zinc-100" />}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const session = await requireMailSession();
  const settings = await getMailSettings(session.email).catch(() => ({ signatureHtml: "" }));
  return <SettingsForm email={session.email} signatureHtml={settings.signatureHtml} />;
}
