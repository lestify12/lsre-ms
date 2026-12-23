import { createPairingCodeAction, createUnlockCodeAction, revokeDeviceAction } from "@/actions/calls";
import { CallsTable } from "@/components/calls-table";
import { ActionForm, SelectField } from "@/components/form";
import { Alert, Badge, Card, Empty, PageHeader, buttonClass } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { listUsers } from "@/lib/services/admin";
import { listCalls, listDevices } from "@/lib/services/calls";

const DAY_MS = 86_400_000;

export default async function CallsPage() {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  const isAdmin = user.role === "admin";
  const [devices, calls, users] = await Promise.all([listDevices(user), listCalls(user), isAdmin ? listUsers() : Promise.resolve([])]);
  const seesAll = isAdmin || user.role === "management";
  const seesTeam = user.role === "sales_manager";
  const people = users.filter((u) => u.isActive).map((u) => ({ value: u.id, label: u.teamName ? `${u.fullName} · ${u.teamName}` : u.fullName }));
  // eslint-disable-next-line react-hooks/purity -- a server render: "now" is the time of this request
  const now = Date.now();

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
          {isAdmin ? (
            <Card title={t.setupTitle}>
              <p className="whitespace-pre-line text-sm leading-6 text-zinc-600">{t.phoneHelp}</p>
              <a href="/downloads/lsre-calls.apk" className={`${buttonClass("secondary")} mt-4 w-full`} download>
                {t.download}
              </a>
              <div className="mt-4">
                <ActionForm action={createPairingCodeAction} submitLabel={t.getCode}>
                  <input type="hidden" name="locale" value={locale} />
                  <SelectField name="userId" label={t.forAgent} defaultValue={user.id} options={people} />
                </ActionForm>
              </div>
            </Card>
          ) : (
            <Card title={t.phoneTitle}>
              <p className="text-sm leading-6 text-zinc-600">{t.agentNote}</p>
            </Card>
          )}
          <Card title={t.devices}>
            {devices.length === 0 ? (
              <Empty>{t.noDevices}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {devices.map((d) => {
                  const stale = !d.lastSeenAt || now - new Date(d.lastSeenAt).getTime() > DAY_MS;
                  return (
                    <li key={d.id} className="py-3">
                      <div className="min-w-0">
                        {isAdmin ? <div className="truncate text-sm font-medium text-zinc-900">{d.userName}</div> : null}
                        <div className={isAdmin ? "truncate text-xs text-zinc-600" : "truncate text-sm font-medium text-zinc-900"}>{d.name}</div>
                        <div className="text-xs text-zinc-500">
                          {d.lastSeenAt ? t.lastSeen.replace("{time}", formatDateTime(String(d.lastSeenAt), locale)) : t.neverSeen}
                        </div>
                        {isAdmin && (d.health === "no_access" || d.health === "no_folder" || stale) ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {d.health === "no_access" ? <Badge tone="red">{t.healthNoAccess}</Badge> : null}
                            {d.health === "no_folder" ? <Badge tone="amber">{t.healthNoFolder}</Badge> : null}
                            {stale && d.lastSeenAt ? <Badge tone="amber">{t.stale}</Badge> : null}
                          </div>
                        ) : null}
                      </div>
                      {isAdmin ? (
                        <div className="mt-2 space-y-2">
                          <ActionForm action={createUnlockCodeAction} inline submitLabel={t.unlockCode} submitVariant="secondary">
                            <input type="hidden" name="locale" value={locale} />
                            <input type="hidden" name="deviceId" value={d.id} />
                          </ActionForm>
                          <ActionForm action={revokeDeviceAction} inline submitLabel={t.unpair} submitVariant="ghost" confirm={t.unpairConfirm}>
                            <input type="hidden" name="deviceId" value={d.id} />
                          </ActionForm>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
