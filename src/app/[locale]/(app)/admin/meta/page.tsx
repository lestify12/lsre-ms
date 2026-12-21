import Link from "next/link";
import { removeWhatsAppAction, saveFunnelSettingsAction, saveWhatsAppAction } from "@/actions/social";
import { disconnectPageAction, refreshFormsAction, retryMetaLeadAction, saveMetaAppAction, setPageLeadsAction, updateMetaFormAction } from "@/actions/meta";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form";
import { Alert, Badge, buttonClass, Card, Empty, NoAccess, PageHeader, Table, Td, Th, type Tone } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { LEAD_TYPES } from "@/lib/services/lead-intake";
import { can } from "@/lib/auth/permissions";
import { listUsers } from "@/lib/services/admin";
import { metaOverview } from "@/lib/services/meta-leads";
import { funnelSettings, recentDms, waTemplates, waUsage } from "@/lib/services/social-funnel";
import { listTeams } from "@/lib/services/users";
import { appBaseUrl } from "@/lib/tokens";
import { CopyValue } from "./copy-value";
import { UsageCard } from "./usage-card";

const STATUS_TONE: Record<string, Tone> = { received: "blue", created: "green", duplicate: "gray", skipped: "gray", failed: "red" };

export default async function MetaLeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale, m } = await getI18n();
  const t = m.meta;
  const user = await requirePermission("manageSettings");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const s = m.social;
  const [sp, data, teams, base, funnel, dms, users] = await Promise.all([
    searchParams,
    metaOverview(),
    listTeams(),
    appBaseUrl(),
    funnelSettings(),
    recentDms(),
    listUsers(),
  ]);
  const templates = funnel.wa.hasToken ? await waTemplates().catch(() => null) : [];
  const directors = users.filter((u) => u.isActive && can(u, "assignLeads")).map((u) => ({ value: u.id, label: u.fullName }));
  const directorName = directors.find((d) => d.value === funnel.salesDirectorId)?.label;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const usageMonth = one(sp.usage) === "last" ? "last" : "this";
  const usage = funnel.wa.phoneNumberId ? await waUsage(user, usageMonth) : null;
  const connected = one(sp.connected);
  const error = one(sp.error);
  const detail = one(sp.detail);
  const ready = Boolean(data.appId && data.hasSecret);
  const teamOptions = teams.map((x) => ({ value: x.id, label: x.name }));
  const typeOptions = LEAD_TYPES.map((x) => ({ value: x, label: m.enums.leadType[x] }));
  const forms = data.pages.flatMap((p) => p.forms.map((f) => ({ ...f, pageName: p.name })));

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <div className="space-y-6">
        {connected ? <Alert tone="green">{t.connected.replace("{count}", connected)}</Alert> : null}
        {error ? (
          <Alert tone="red">
            {t.errors[error] ?? t.errors.meta}
            {detail ? ` (${detail})` : ""}
          </Alert>
        ) : null}

        <Card
          title={t.step1}
          actions={
            <FormDrawer label={data.appId ? t.editApp : t.setUpApp} variant={data.appId ? "secondary" : "primary"} title={t.guideTitle} size="lg">
              <ol className="mb-5 list-decimal space-y-2 ps-5 text-sm text-zinc-700">
                {t.guide.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="-mt-2 mb-5 text-sm text-zinc-600">{s.igGuide}</p>
              <div className="mb-6 space-y-3 rounded-lg border border-zinc-200 p-3">
                <CopyValue label={t.redirectUri} value={`${base}/api/meta/callback`} copy={t.copy} copied={t.copied} />
                <CopyValue label={t.webhookUrl} value={`${base}/api/meta/webhook`} copy={t.copy} copied={t.copied} />
                <CopyValue label={t.verifyToken} value={data.verifyToken} copy={t.copy} copied={t.copied} />
              </div>
              <ActionForm action={saveMetaAppAction} submitLabel={m.common.save}>
                <TextField name="appId" label={t.appId} defaultValue={data.appId ?? ""} inputMode="numeric" autoComplete="off" dir="ltr" />
                <TextField
                  name="appSecret"
                  label={t.appSecret}
                  type="password"
                  autoComplete="off"
                  dir="ltr"
                  hint={data.hasSecret ? t.appSecretKeep : undefined}
                />
              </ActionForm>
            </FormDrawer>
          }
        >
          <p className="mb-4 text-sm text-zinc-600">{t.step1Help}</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="text-xs font-medium text-zinc-500">{t.appId}</div>
              <div dir="ltr" className="mt-1 text-sm text-zinc-900">{data.appId ?? t.notSet}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-zinc-500">{t.appSecret}</div>
              <div className="mt-1 text-sm text-zinc-900">{data.hasSecret ? t.appSecretSaved : t.notSet}</div>
            </div>
            <CopyValue label={t.webhookUrl} value={`${base}/api/meta/webhook`} copy={t.copy} copied={t.copied} />
            <CopyValue label={t.verifyToken} value={data.verifyToken} copy={t.copy} copied={t.copied} />
          </div>
        </Card>

        <Card
          title={t.step2}
          actions={
            ready ? (
              <a href={`/api/meta/connect?locale=${locale}`} className={buttonClass(data.pages.length ? "secondary" : "primary", "sm")}>
                {data.pages.length ? t.reconnect : t.connect}
              </a>
            ) : (
              <span className="text-xs text-zinc-500">{t.needApp}</span>
            )
          }
        >
          <p className="mb-4 text-sm text-zinc-600">
            {t.step2Help}
            {data.connectedAs ? <span className="ms-1 text-zinc-500">· {t.connectedAs.replace("{name}", data.connectedAs)}</span> : null}
          </p>
          {data.pages.length === 0 ? (
            <Empty>{t.noPages}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t.page}</Th>
                  <Th>{t.leads}</Th>
                  <Th>{t.step3.replace(/^\d+\.\s*/, "")}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {data.pages.map((p) => (
                  <tr key={p.pageId}>
                    <Td className="font-medium text-zinc-900">
                      {p.name}
                      {p.lastError ? <div className="mt-1 text-xs font-normal text-red-700">{p.lastError}</div> : null}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={p.subscribed ? "green" : "gray"}>{p.subscribed ? t.leadsOn : t.leadsOff}</Badge>
                        {p.subscribed ? <Badge tone={p.messagesOn ? "green" : "gray"}>{p.messagesOn ? s.messagesOn : s.messagesOff}</Badge> : null}
                      </div>
                      {p.instagramUsername ? <div className="mt-1 text-xs text-zinc-500">Instagram @{p.instagramUsername}</div> : null}
                    </Td>
                    <Td>{p.forms.length}</Td>
                    <Td>
                      <div className="flex flex-wrap justify-end gap-2">
                        <ActionForm action={setPageLeadsAction} inline submitLabel={p.subscribed ? t.turnOff : t.turnOn} submitVariant="secondary">
                          <input type="hidden" name="pageId" value={p.pageId} />
                          {p.subscribed ? null : <input type="hidden" name="on" value="on" />}
                        </ActionForm>
                        <ActionForm action={refreshFormsAction} inline submitLabel={t.refreshForms} submitVariant="secondary">
                          <input type="hidden" name="pageId" value={p.pageId} />
                        </ActionForm>
                        <ActionForm action={disconnectPageAction} inline submitLabel={t.disconnect} submitVariant="danger" confirm={t.disconnectConfirm}>
                          <input type="hidden" name="pageId" value={p.pageId} />
                        </ActionForm>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title={t.step3}>
            <p className="mb-4 text-sm text-zinc-600">{t.step3Help}</p>
            {data.pages.length === 0 ? (
              <Empty>{t.noPages}</Empty>
            ) : forms.length === 0 ? (
              <Empty>{t.noForms}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{t.form}</Th>
                    <Th>{t.page}</Th>
                    <Th>{t.formStatus}</Th>
                    <Th>{t.leadType}</Th>
                    <Th>{t.team}</Th>
                    <Th>{t.active}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {forms.map((f) => (
                    <tr key={f.formId}>
                      <Td className="font-medium text-zinc-900">{f.name}</Td>
                      <Td>{f.pageName}</Td>
                      <Td>{f.status ?? "—"}</Td>
                      <Td>{m.enums.leadType[f.leadType]}</Td>
                      <Td>{f.teamName ?? t.pool}</Td>
                      <Td>
                        <Badge tone={f.enabled ? "green" : "gray"}>{f.enabled ? m.common.yes : m.common.no}</Badge>
                      </Td>
                      <Td className="text-end">
                        <FormDrawer label={t.editForm} title={f.name} description={t.step3Help} size="md">
                          <ActionForm action={updateMetaFormAction} submitLabel={m.common.save}>
                            <input type="hidden" name="formId" value={f.formId} />
                            <CheckboxField name="enabled" label={t.active} defaultChecked={f.enabled} />
                            <SelectField name="leadType" label={t.leadType} defaultValue={f.leadType} options={typeOptions} />
                            <SelectField name="teamId" label={t.team} placeholder={t.pool} defaultValue={f.teamId ?? ""} options={teamOptions} />
                          </ActionForm>
                        </FormDrawer>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

        <Card
          title={s.funnelTitle}
          actions={
            <FormDrawer label={s.editFunnel} title={s.funnelTitle} description={s.funnelHelp} size="lg">
              <ActionForm action={saveFunnelSettingsAction} submitLabel={m.common.save}>
                <SelectField name="salesDirectorId" label={s.salesDirector} placeholder={s.noDirector} defaultValue={funnel.salesDirectorId ?? ""} options={directors} />
                <CheckboxField name="dmAutoReply" label={s.dmAutoReply} defaultChecked={funnel.dmAutoReply} />
                <TextAreaField name="dmAskText" label={s.dmAskText} hint={s.dmAskHint} rows={5} defaultValue={funnel.dmAskText} />
                <TextAreaField name="dmThanksText" label={s.dmThanksText} rows={2} defaultValue={funnel.dmThanksText} />
              </ActionForm>
            </FormDrawer>
          }
        >
          <p className="mb-4 text-sm text-zinc-600">{s.funnelHelp}</p>
          <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="text-xs font-medium text-zinc-500">{s.salesDirector}</div>
              <div className="mt-1 text-sm text-zinc-900">{directorName ?? s.noDirector}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-zinc-500">Messenger · Instagram</div>
              <div className="mt-1">
                <Badge tone={funnel.dmAutoReply ? "green" : "gray"}>{funnel.dmAutoReply ? s.autoReplyOn : s.autoReplyOff}</Badge>
              </div>
            </div>
          </div>
          <h3 className="mb-2 text-sm font-semibold text-zinc-900">{s.recentDms}</h3>
          {dms.length === 0 ? (
            <Empty>{s.noDms}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t.received}</Th>
                  <Th>{t.name}</Th>
                  <Th>{s.source}</Th>
                  <Th>{t.status}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {dms.map((d) => (
                  <tr key={`${d.platform}:${d.senderId}`}>
                    <Td>{formatDateTime(d.updatedAt, locale)}</Td>
                    <Td className="font-medium text-zinc-900">{d.name ?? "—"}</Td>
                    <Td>{m.enums.leadSource[d.platform as "facebook" | "instagram"] ?? d.platform}</Td>
                    <Td>
                      {d.leadId ? <Badge tone="green">{s.gotPhone}</Badge> : d.askedAt ? <Badge tone="blue">{s.asked}</Badge> : <Badge>—</Badge>}
                      {d.lastError ? <div className="mt-1 text-xs text-red-700">{d.lastError}</div> : null}
                    </Td>
                    <Td className="text-end">
                      {d.leadId ? (
                        <Link href={`/${locale}/leads/${d.leadId}`} className="text-sm font-medium text-brand-700 hover:underline">
                          {t.openLead}
                        </Link>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card
          title={s.waTitle}
          actions={
            <div className="flex gap-2">
              {funnel.wa.phoneNumberId ? (
                <ActionForm action={removeWhatsAppAction} inline submitLabel={s.waRemove} submitVariant="ghost" confirm={s.waRemoveConfirm} />
              ) : null}
              <FormDrawer label={funnel.wa.phoneNumberId ? s.waChange : s.waSetUp} variant={funnel.wa.phoneNumberId ? "secondary" : "primary"} title={s.waGuideTitle} size="lg">
                <ol className="mb-5 list-decimal space-y-2 ps-5 text-sm text-zinc-700">
                  {s.waGuide.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <div className="mb-6 space-y-3 rounded-lg border border-zinc-200 p-3">
                  <CopyValue label={t.webhookUrl} value={`${base}/api/meta/webhook`} copy={t.copy} copied={t.copied} />
                  <CopyValue label={t.verifyToken} value={data.verifyToken} copy={t.copy} copied={t.copied} />
                </div>
                <ActionForm action={saveWhatsAppAction} submitLabel={m.common.save}>
                  <TextField name="phoneNumberId" label={s.phoneNumberId} defaultValue={funnel.wa.phoneNumberId ?? ""} inputMode="numeric" autoComplete="off" dir="ltr" />
                  <TextField name="businessId" label={s.businessId} defaultValue={funnel.wa.businessId ?? ""} inputMode="numeric" autoComplete="off" dir="ltr" />
                  <TextField name="accessToken" label={s.accessToken} type="password" autoComplete="off" dir="ltr" hint={funnel.wa.hasToken ? s.accessTokenKeep : undefined} />
                </ActionForm>
              </FormDrawer>
            </div>
          }
        >
          <p className="mb-4 text-sm text-zinc-600">{s.waHelp}</p>
          {funnel.wa.phoneNumberId ? (
            <div className="space-y-4">
              <div className="text-sm text-zinc-900">
                <span dir="ltr" className="font-medium">{funnel.wa.displayPhone ?? funnel.wa.phoneNumberId}</span>
                {funnel.wa.verifiedName ? <span className="ms-2 text-zinc-500">· {funnel.wa.verifiedName}</span> : null}
              </div>
              <div>
                <div className="mb-1 text-xs font-medium text-zinc-500">{s.templates}</div>
                {templates === null ? (
                  <p className="text-sm text-red-700">{t.errors.meta}</p>
                ) : templates.length === 0 ? (
                  <p className="text-sm text-zinc-500">{s.noTemplates}</p>
                ) : (
                  <ul className="space-y-1 text-sm text-zinc-700">
                    {templates.map((tp) => (
                      <li key={`${tp.name}:${tp.language}`}>
                        <span dir="ltr" className="font-mono text-xs">{tp.name}</span> <span className="text-zinc-400">({tp.language})</span>
                        <span className="ms-2 text-zinc-500">{tp.body.slice(0, 120)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <Empty>{s.waNotSet}</Empty>
          )}
        </Card>

        {usage ? <UsageCard usage={usage} month={usageMonth} locale={locale} s={s} /> : null}

        <Card
          title={t.recent}
          actions={
            <a href="https://developers.facebook.com/tools/lead-ads-testing" target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")}>
              {t.testTool}
            </a>
          }
        >
          <p className="mb-4 text-sm text-zinc-600">
            {t.recentHelp}
            {data.stats.total ? (
              <span className="ms-1 text-zinc-500">
                · {t.stats.replace("{total}", String(data.stats.total)).replace("{created}", String(data.stats.created)).replace("{failed}", String(data.stats.failed))}
              </span>
            ) : null}
          </p>
          {data.events.length === 0 ? (
            <Empty>{t.noLeads}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t.received}</Th>
                  <Th>{t.name}</Th>
                  <Th>{t.form}</Th>
                  <Th>{t.status}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {data.events.map((e) => (
                  <tr key={e.leadgenId}>
                    <Td>{formatDateTime(e.receivedAt, locale)}</Td>
                    <Td className="font-medium text-zinc-900">{e.name ?? "—"}</Td>
                    <Td>{e.formName ?? "—"}</Td>
                    <Td>
                      <Badge tone={STATUS_TONE[e.status] ?? "gray"}>{t.statuses[e.status] ?? e.status}</Badge>
                      {e.error ? <div className="mt-1 text-xs text-red-700">{e.error}</div> : null}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-2">
                        {e.leadId ? (
                          <Link href={`/${locale}/leads/${e.leadId}`} className="text-sm font-medium text-brand-700 hover:underline">
                            {t.openLead}
                          </Link>
                        ) : null}
                        {e.status === "failed" || e.status === "received" ? (
                          <ActionForm action={retryMetaLeadAction} inline submitLabel={t.retry} submitVariant="secondary">
                            <input type="hidden" name="leadgenId" value={e.leadgenId} />
                          </ActionForm>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
