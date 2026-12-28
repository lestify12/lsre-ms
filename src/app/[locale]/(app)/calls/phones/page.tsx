import Link from "next/link";
import { createPairingCodeAction, createUnlockCodeAction, renameDeviceAction, revokeDeviceAction } from "@/actions/calls";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { Badge, Card, Empty, NoAccess, PageHeader, Table, Td, Th, buttonClass } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime, formatDay } from "@/lib/format";
import { listUsers } from "@/lib/services/admin";
import { callAiServices } from "@/lib/services/call-ai";
import { listDevices } from "@/lib/services/calls";

// Per-user data with no route params: render on request (the (app) loading screen shows meanwhile).
export const instant = false;

const DAY_MS = 86_400_000;

/** Admins only: the phones that send calls, who handles each, and setting a new one up. */
export default async function CallPhonesPage() {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  if (user.role !== "admin") return <NoAccess message={m.common.noAccess} />;
  const [devices, users] = await Promise.all([listDevices(user), listUsers()]);
  const people = users.filter((u) => u.isActive).map((u) => ({ value: u.id, label: u.teamName ? `${u.fullName} · ${u.teamName}` : u.fullName }));
  // eslint-disable-next-line react-hooks/purity -- a server render: "now" is the time of this request
  const now = Date.now();
  const ai = callAiServices();

  return (
    <>
      <PageHeader
        title={t.phonesTitle}
        subtitle={t.phonesSubtitle}
        actions={
          <>
            <Link href={`/${locale}/calls`} className="text-sm font-medium text-brand-700 hover:underline">
              ← {t.back}
            </Link>
            <FormDrawer label={t.setupTitle} title={t.setupTitle} size="md">
              <p className="whitespace-pre-line text-sm leading-6 text-zinc-600">{t.phoneHelp}</p>
              <a href="/api/calls/app" className={`${buttonClass("secondary")} my-4 w-full`} download>
                {t.download}
              </a>
              <ActionForm action={createPairingCodeAction} submitLabel={t.getCode}>
                <input type="hidden" name="locale" value={locale} />
                <SelectField name="userId" label={t.forAgent} defaultValue={user.id} options={people} />
              </ActionForm>
            </FormDrawer>
          </>
        }
      />
      <Card>
        {devices.length === 0 ? (
          <Empty>{t.noDevices}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t.phoneName}</Th>
                <Th>{t.handledBy}</Th>
                <Th>{t.model}</Th>
                <Th>{t.pairedOn}</Th>
                <Th>{t.status}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => {
                const stale = !d.lastSeenAt || now - new Date(d.lastSeenAt).getTime() > DAY_MS;
                return (
                  <tr key={d.id} className="align-top">
                    <Td className="font-medium text-zinc-900">{d.label ?? <span className="text-zinc-400">—</span>}</Td>
                    <Td>{d.userName}</Td>
                    <Td className="text-zinc-600">{d.name}</Td>
                    <Td className="whitespace-nowrap text-zinc-600">{formatDay(new Date(d.createdAt).toISOString().slice(0, 10), locale)}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        {d.health === "no_access" ? <Badge tone="red">{t.healthNoAccess}</Badge> : null}
                        {d.health === "no_folder" ? <Badge tone="amber">{t.healthNoFolder}</Badge> : null}
                        {stale && d.lastSeenAt ? <Badge tone="amber">{t.stale}</Badge> : null}
                        {!stale && d.health === "ok" ? <Badge tone="green">{t.statusOk}</Badge> : null}
                        {d.smsAccess === true ? <Badge tone="green">{t.smsOn}</Badge> : null}
                        {d.smsAccess === false ? <Badge tone="amber">{t.smsOff}</Badge> : null}
                        {d.locationAccess === "off" ? <Badge tone="amber">{t.locationAccessOff}</Badge> : null}
                        {d.locationAccess === "background_off" ? <Badge tone="amber">{t.locationAccessBackground}</Badge> : null}
                      </div>
                      <div className="mt-1 text-xs text-zinc-500">
                        {d.lastSeenAt ? t.lastSeen.replace("{time}", formatDateTime(String(d.lastSeenAt), locale)) : t.neverSeen}
                      </div>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-start justify-end gap-2">
                        <FormDrawer label={t.rename} title={t.phoneName} size="md">
                          <ActionForm action={renameDeviceAction} submitLabel={m.common.save}>
                            <input type="hidden" name="deviceId" value={d.id} />
                            <TextField name="label" label={t.phoneName} defaultValue={d.label ?? ""} placeholder={t.phoneNamePlaceholder} maxLength={60} />
                          </ActionForm>
                        </FormDrawer>
                        <FormDrawer label={t.unlockCode} title={t.unlockCode} size="md">
                          <ActionForm action={createUnlockCodeAction} submitLabel={t.unlockCode}>
                            <input type="hidden" name="locale" value={locale} />
                            <input type="hidden" name="deviceId" value={d.id} />
                          </ActionForm>
                        </FormDrawer>
                        <ActionForm action={revokeDeviceAction} inline submitLabel={t.unpair} submitVariant="ghost" confirm={t.unpairConfirm}>
                          <input type="hidden" name="deviceId" value={d.id} />
                        </ActionForm>
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <Card title={t.aiTitle} className="mt-6">
        <p className="text-sm leading-6 text-zinc-600">{t.aiHelp}</p>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          {([
            [t.aiGroq, ai.groq],
            [t.aiOpenai, ai.openai],
          ] as const).map(([label, on]) => (
            <span key={label} className="flex items-center gap-2">
              {label} <Badge tone={on ? "green" : "gray"}>{on ? t.aiOn : t.aiOff}</Badge>
            </span>
          ))}
        </div>
      </Card>
    </>
  );
}
