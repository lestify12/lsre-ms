import { addAgentAssignmentAction, agentAssignmentStepAction, checkIntegrationAction, integrationLabelAction, saveMarketingSettingsAction } from "@/actions/marketing";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, SelectField, TextField } from "@/components/form";
import { Alert, Badge, Card, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { handoverTargets, marketingSettings } from "@/lib/services/marketing/common";
import { agentAssignmentList, integrationList } from "@/lib/services/marketing/settings";
import { integrationTone } from "@/lib/tones";
import { PlatformTag } from "../_ui";

const PLATFORMS = ["instagram", "facebook", "whatsapp"] as const;

export default async function MarketingSettingsPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "manageMarketingSettings")) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.settings;
  const [integrations, settings, rota, people] = await Promise.all([integrationList(user), marketingSettings(), agentAssignmentList(), handoverTargets()]);

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <div className="space-y-4">
        <Card title={t.integrations}>
          <p className="mb-3 text-sm text-zinc-600">{t.integrationsHint}</p>
          <Table>
            <thead>
              <tr>
                <Th>{t.provider}</Th>
                <Th>{t.status}</Th>
                <Th>{t.needs}</Th>
                <Th>{t.lastChecked}</Th>
                <Th>{t.label}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {integrations.map((i) => (
                <tr key={i.id}>
                  <Td>
                    <div className="flex items-center gap-2">
                      {i.platform ? <PlatformTag platform={i.platform} m={m} iconOnly /> : <span className="size-3.5" />}
                      <span className="font-medium text-zinc-900">{mk.enums.provider[i.provider]}</span>
                    </div>
                  </Td>
                  <Td>
                    <Badge tone={integrationTone(i.effectiveStatus)}>{mk.enums.integrationStatus[i.effectiveStatus]}</Badge>
                  </Td>
                  <Td className="max-w-80">
                    {i.missing.length === 0 && i.effectiveStatus !== "not_connected" ? (
                      <span className="text-xs text-zinc-600">{t.allSet}</span>
                    ) : (
                      <ul className="flex flex-wrap gap-1">
                        {i.required.map((name) => (
                          <li key={name}>
                            <code dir="ltr" className={i.missing.includes(name) ? "rounded bg-zinc-100 px-1 py-0.5 text-[0.6875rem] text-zinc-700" : "rounded bg-emerald-50 px-1 py-0.5 text-[0.6875rem] text-emerald-800"}>
                              {name}
                            </code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Td>
                  <Td className="text-xs whitespace-nowrap text-zinc-600">{i.lastCheckedAt ? formatDateTime(i.lastCheckedAt, locale) : t.never}</Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <span className={i.displayName ? "text-sm text-zinc-900" : "text-sm text-zinc-400"}>{i.displayName || mk.none}</span>
                      <FormDrawer label={mk.edit} title={`${t.label} · ${mk.enums.provider[i.provider]}`} variant="ghost" size="md">
                        <ActionForm action={integrationLabelAction} submitLabel={t.saveLabel}>
                          <input type="hidden" name="provider" value={i.provider} />
                          <TextField name="displayName" label={t.label} placeholder={t.labelHint} defaultValue={i.displayName ?? ""} maxLength={120} />
                        </ActionForm>
                      </FormDrawer>
                    </div>
                  </Td>
                  <Td className="text-end">
                    <ActionForm action={checkIntegrationAction} inline submitLabel={t.check} submitVariant="secondary">
                      <input type="hidden" name="provider" value={i.provider} />
                    </ActionForm>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <div className="grid gap-4 xl:grid-cols-2">
          <Card
            title={t.rules}
            actions={
              <FormDrawer label={mk.edit} title={t.rules}>
                <ActionForm action={saveMarketingSettingsAction} submitLabel={t.save}>
                  <CheckboxField name="managersApprovePosts" label={t.managersApprovePosts} defaultChecked={settings?.managersApprovePosts ?? true} />
                  <CheckboxField name="autoAssignConversations" label={t.autoAssign} defaultChecked={settings?.autoAssignConversations ?? false} />
                </ActionForm>
              </FormDrawer>
            }
          >
            <dl className="space-y-3 text-sm">
              {[
                { label: t.managersApprovePosts, on: settings?.managersApprovePosts ?? true },
                { label: t.autoAssign, on: settings?.autoAssignConversations ?? false },
              ].map((r) => (
                <div key={r.label} className="flex items-start justify-between gap-3">
                  <dt className="text-zinc-700">{r.label}</dt>
                  <dd className="shrink-0">
                    <Badge tone={r.on ? "green" : "gray"}>{r.on ? m.common.yes : m.common.no}</Badge>
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title={t.tokensTitle}>
            <Alert tone="amber">{t.tokensBody}</Alert>
          </Card>
        </div>

        <Card
          title={t.routing}
          actions={
            <FormDrawer label={t.add} title={t.routing} description={t.routingHint} size="md">
              <ActionForm action={addAgentAssignmentAction} submitLabel={t.add}>
                <SelectField name="userId" label={t.person} required placeholder="—" options={people.map((p) => ({ value: p.id, label: `${p.fullName} · ${m.enums.userRole[p.role]}` }))} />
                <SelectField name="platform" label={t.platform} required options={PLATFORMS.map((p) => ({ value: p, label: mk.platform[p] }))} />
              </ActionForm>
            </FormDrawer>
          }
        >
          <p className="text-sm text-zinc-600">{t.routingHint}</p>
          {rota.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-500">{t.noRouting}</p>
          ) : (
            <div className="mt-4">
              <Table>
                <thead>
                  <tr>
                    <Th>{t.person}</Th>
                    <Th>{t.platform}</Th>
                    <Th>{t.status}</Th>
                    <Th>{t.lastAssigned}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {rota.map((r) => (
                    <tr key={r.id}>
                      <Td>
                        <div className="font-medium text-zinc-900">{r.fullName}</div>
                        <div className="text-xs text-zinc-500">{m.enums.userRole[r.role]}</div>
                      </Td>
                      <Td><PlatformTag platform={r.platform} m={m} /></Td>
                      <Td><Badge tone={r.isActive && r.userActive ? "green" : "gray"}>{r.isActive && r.userActive ? t.active : t.paused}</Badge></Td>
                      <Td className="text-xs text-zinc-600">{r.lastAssignedAt ? formatDateTime(r.lastAssignedAt, locale) : t.never}</Td>
                      <Td>
                        <div className="flex justify-end gap-1">
                          <ActionForm action={agentAssignmentStepAction} inline>
                            <input type="hidden" name="assignmentId" value={r.id} />
                            <input type="hidden" name="step" value={r.isActive ? "pause" : "resume"} />
                            <button type="submit" className="rounded-md px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100">{r.isActive ? t.pause : t.resume}</button>
                          </ActionForm>
                          <ActionForm action={agentAssignmentStepAction} inline confirm={t.removeConfirm}>
                            <input type="hidden" name="assignmentId" value={r.id} />
                            <input type="hidden" name="step" value="remove" />
                            <button type="submit" className="rounded-md px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50">{t.remove}</button>
                          </ActionForm>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
