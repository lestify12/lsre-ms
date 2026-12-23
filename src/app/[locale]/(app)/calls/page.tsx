import { createPairingCodeAction, revokeDeviceAction } from "@/actions/calls";
import { CallsTable } from "@/components/calls-table";
import { ActionForm } from "@/components/form";
import { Alert, Card, Empty, PageHeader, buttonClass } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { listCalls, listDevices } from "@/lib/services/calls";

export default async function CallsPage() {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  const [devices, calls] = await Promise.all([listDevices(user), listCalls(user)]);
  const seesAll = user.role === "admin" || user.role === "management";
  const seesTeam = user.role === "sales_manager";
  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <div className="mb-6">
        <Alert tone="amber">{t.consent}</Alert>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title={seesAll ? t.recentAll : seesTeam ? t.recentTeam : t.recent}>
            <CallsTable calls={calls} locale={locale} m={m} showAgent={seesAll || seesTeam} />
          </Card>
        </div>
        <div className="space-y-6">
          <Card title={t.phoneTitle}>
            <p className="whitespace-pre-line text-sm leading-6 text-zinc-600">{t.phoneHelp}</p>
            <a href="/downloads/lsre-calls.apk" className={`${buttonClass("secondary")} mt-4 w-full`} download>
              {t.download}
            </a>
            <div className="mt-3">
              <ActionForm action={createPairingCodeAction} submitLabel={t.getCode}>
                <input type="hidden" name="locale" value={locale} />
              </ActionForm>
            </div>
          </Card>
          <Card title={t.devices}>
            {devices.length === 0 ? (
              <Empty>{t.noDevices}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {devices.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-zinc-900">{d.name}</div>
                      <div className="text-xs text-zinc-500">
                        {d.lastSeenAt ? t.lastSeen.replace("{time}", formatDateTime(String(d.lastSeenAt), locale)) : t.neverSeen}
                      </div>
                    </div>
                    <ActionForm action={revokeDeviceAction} inline submitLabel={t.unpair} submitVariant="ghost" confirm={t.unpairConfirm}>
                      <input type="hidden" name="deviceId" value={d.id} />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
