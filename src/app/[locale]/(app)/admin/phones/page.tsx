import { addWebAppsAction, phoneCommandAction, savePhonePolicyAction, saveServiceAccountAction } from "@/actions/phones";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, TextAreaField, TextField } from "@/components/form";
import { Alert, Badge, buttonClass, Card, Empty, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { listUsers } from "@/lib/services/admin";
import { listPhones, phonesOverview, type ManagedPhone } from "@/lib/services/phones";
import { EnrolPhone } from "./enrol-phone";
import { ManagedPlay } from "./managed-play";

export default async function PhonesPage({ searchParams }: PageProps<"/[locale]/admin/phones">) {
  const { locale, m } = await getI18n();
  const t = m.phones;
  const user = await requirePermission("manageSettings");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const [sp, data, users] = await Promise.all([searchParams, phonesOverview(), listUsers()]);
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const error = one(sp.error);
  const detail = one(sp.detail);
  const ready = Boolean(data.enterpriseName);
  let phones: ManagedPhone[] = [];
  let loadError: string | null = null;
  if (ready) {
    try {
      phones = await listPhones();
    } catch (err) {
      loadError = err instanceof Error ? err.message.slice(0, 300) : "error";
    }
  }
  const agents = users.filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.fullName }));
  const o = data.options;

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <div className="space-y-6">
        {one(sp.connected) ? <Alert tone="green">{t.connected}</Alert> : null}
        {error ? (
          <Alert tone="red">
            {t.errors[error] ?? t.errors.google}
            {detail ? ` (${detail})` : ""}
          </Alert>
        ) : null}

        <Card
          title={t.step1}
          actions={
            <FormDrawer label={data.hasServiceAccount ? t.replaceKey : t.setUpGoogle} variant={data.hasServiceAccount ? "secondary" : "primary"} title={t.guideTitle} size="lg">
              <ol className="mb-5 list-decimal space-y-2 ps-5 text-sm text-zinc-700">
                {t.guide.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <ActionForm action={saveServiceAccountAction} submitLabel={m.common.save}>
                <TextAreaField name="json" label={t.keyLabel} rows={8} required dir="ltr" autoComplete="off" spellCheck={false} />
              </ActionForm>
            </FormDrawer>
          }
        >
          {data.hasServiceAccount ? <StepDone>{fmt(t.step1Done, { project: data.projectId ?? "" })}</StepDone> : <p className="text-sm text-zinc-600">{t.step1Note}</p>}
        </Card>

        <Card
          title={t.step2}
          actions={
            data.hasServiceAccount && !ready ? (
              <a href={`/api/phones/connect?locale=${locale}`} className={buttonClass("primary", "sm")}>
                {t.signUp}
              </a>
            ) : null
          }
        >
          {ready ? <StepDone>{fmt(t.step2Done, { name: data.enterpriseLabel ?? data.enterpriseName ?? "" })}</StepDone> : <p className="text-sm text-zinc-600">{t.step2Note}</p>}
        </Card>

        {ready ? (
          <>
            <Card title={t.step3}>
              <p className="mb-4 max-w-3xl text-sm text-zinc-700">{t.step3Note}</p>
              <div className="mb-5 flex flex-wrap gap-2">
                <a href="/api/calls/app" className={buttonClass("secondary", "md")} download>
                  {t.downloadApk}
                </a>
              </div>
              <ManagedPlay />
              <div className="mt-6 border-t border-zinc-100 pt-4">
                <h3 className="text-sm font-medium text-zinc-900">{t.webApps}</h3>
                <p className="mb-3 text-sm text-zinc-600">{t.webAppsNote}</p>
                {o.webApps.length ? (
                  <StepDone>{fmt(t.webAppsDone, { n: o.webApps.length })}</StepDone>
                ) : (
                  <ActionForm action={addWebAppsAction} inline submitLabel={t.webAppsAdd} submitVariant="secondary">
                    <span />
                  </ActionForm>
                )}
              </div>
            </Card>

            <Card title={t.step4}>
              <p className="mb-4 max-w-3xl text-sm text-zinc-600">{t.step4Note}</p>
              {data.policyError ? (
                <div className="mb-4">
                  <Alert tone="red">{fmt(t.syncError, { error: data.policyError })}</Alert>
                </div>
              ) : data.policySyncedAt ? (
                <p className="mb-4 text-xs text-zinc-500">{fmt(t.synced, { when: formatDateTime(data.policySyncedAt, locale) })}</p>
              ) : null}
              <ActionForm action={savePhonePolicyAction} submitLabel={t.saveRules}>
                <div className="space-y-2">
                  <CheckboxField name="blockScreenshots" label={t.blockScreenshots} defaultChecked={o.blockScreenshots} />
                  <CheckboxField name="allowCamera" label={t.allowCamera} defaultChecked={o.allowCamera} />
                  <CheckboxField name="lockStatusBar" label={t.lockStatusBar} defaultChecked={o.lockStatusBar} />
                </div>
                <TextField name="frpEmail" type="email" label={t.frpEmail} hint={t.frpHint} defaultValue={o.frpEmail ?? ""} dir="ltr" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField name="wifiSsid" label={t.wifiSsid} defaultValue={o.wifiSsid ?? ""} dir="ltr" autoComplete="off" />
                  <TextField
                    name="wifiPassword"
                    type="password"
                    label={t.wifiPassword}
                    hint={data.hasWifiPassword ? t.wifiPasswordSaved : undefined}
                    dir="ltr"
                    autoComplete="new-password"
                  />
                </div>
                {data.hasWifiPassword ? <CheckboxField name="clearWifiPassword" label={t.clearWifiPassword} /> : null}
              </ActionForm>
            </Card>

            <Card title={t.phones}>
              <p className="mb-4 text-sm text-zinc-600">{t.phonesNote}</p>
              <EnrolPhone agents={agents} />
              <div className="mt-6 overflow-hidden rounded-lg border border-zinc-200">
                {loadError ? (
                  <div className="p-4">
                    <Alert tone="red">{fmt(t.loadError, { error: loadError })}</Alert>
                  </div>
                ) : phones.length === 0 ? (
                  <Empty>{t.noPhones}</Empty>
                ) : (
                  <Table>
                    <thead>
                      <tr>
                        <Th>{t.agent}</Th>
                        <Th>{t.model}</Th>
                        <Th>{t.state}</Th>
                        <Th>{t.lastSeen}</Th>
                        <Th />
                      </tr>
                    </thead>
                    <tbody>
                      {phones.map((p) => (
                        <tr key={p.id}>
                          <Td className="font-medium text-zinc-900">{p.agentName ?? <span className="text-zinc-500">{t.unknownAgent}</span>}</Td>
                          <Td>
                            <div>{p.model}</div>
                            <div className="text-xs text-zinc-500" dir="ltr">
                              {[p.android ? `Android ${p.android}` : null, p.serial].filter(Boolean).join(" · ")}
                            </div>
                          </Td>
                          <Td>
                            <div className="flex flex-wrap gap-1.5">
                              <Badge tone={p.state === "ACTIVE" ? "green" : p.state === "PROVISIONING" ? "blue" : "gray"}>{t.states[p.state] ?? p.state}</Badge>
                              <Badge tone={p.compliant ? "green" : "amber"}>{p.compliant ? t.compliant : t.notCompliant}</Badge>
                            </div>
                            {p.problems.length ? (
                              <ul className="mt-1 text-xs text-amber-700" dir="ltr">
                                {p.problems.map((x) => (
                                  <li key={x}>{x}</li>
                                ))}
                              </ul>
                            ) : null}
                          </Td>
                          <Td className="text-zinc-600">{p.lastSeen ? formatDateTime(p.lastSeen, locale) : "—"}</Td>
                          <Td>
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {(["lock", "reboot"] as const).map((c) => (
                                <ActionForm key={c} action={phoneCommandAction} inline submitLabel={t[c]} submitVariant="secondary">
                                  <input type="hidden" name="deviceId" value={p.id} />
                                  <input type="hidden" name="command" value={c} />
                                </ActionForm>
                              ))}
                              <ActionForm action={phoneCommandAction} inline submitLabel={t.wipe} submitVariant="danger" confirm={t.wipeConfirm}>
                                <input type="hidden" name="deviceId" value={p.id} />
                                <input type="hidden" name="command" value="wipe" />
                              </ActionForm>
                            </div>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </div>
            </Card>
          </>
        ) : null}
      </div>
    </>
  );
}

function StepDone({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm text-emerald-700">
      <span className="grid size-5 place-items-center rounded-full bg-emerald-100 text-xs">✓</span>
      {children}
    </p>
  );
}
