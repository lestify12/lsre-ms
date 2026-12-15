import Link from "next/link";
import { resolveAmlReportAction } from "@/actions/compliance";
import { completeActivityAction } from "@/actions/records";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, TextField } from "@/components/form";
import { Badge, Card, Empty, PageHeader, Stat, StatGroup } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { STAGE_FLOW } from "@/lib/domain/deal-stages";
import { formatAed, formatAedCompact, formatDateTime, formatDay } from "@/lib/format";
import { dashboardData } from "@/lib/services/dashboard";
import { dealTone } from "@/lib/tones";

export default async function DashboardPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const d = await dashboardData(user);
  const base = `/${locale}`;
  const maxStage = Math.max(1, ...d.stageCounts.map((s) => Number(s.n)));

  return (
    <>
      <PageHeader title={m.dashboard.title} subtitle={fmt(m.dashboard.greeting, { name: user.fullName })} />
      <div className="space-y-6">
        <div className="flex flex-wrap gap-3">
          {d.leadStats ? (
            <StatGroup title={m.dashboard.groupLeads} className="min-w-72 flex-[3]">
              <Stat label={m.dashboard.myOpenLeads} value={d.leadStats.open} href={`${base}/leads?view=mine`} />
              <Stat label={m.dashboard.leadsNeedingFollowUp} value={d.leadStats.idle} href={`${base}/leads?view=mine`} tone={Number(d.leadStats.idle) > 0 ? "amber" : undefined} />
              <Stat label={m.dashboard.poolLeads} value={d.poolCount ?? 0} href={`${base}/leads?view=pool`} />
            </StatGroup>
          ) : null}
          {d.dealStats ? (
            <StatGroup title={m.dashboard.groupDeals} className="min-w-72 flex-[2]">
              <Stat label={m.dashboard.openDeals} value={d.dealStats.open} href={`${base}/deals`} />
              <Stat label={m.dashboard.pipelineValue} value={formatAedCompact(d.dealStats.value ?? 0, locale)} />
            </StatGroup>
          ) : null}
          {d.commission ? (
            <StatGroup title={m.dashboard.groupCommission} className="min-w-72 flex-[2]">
              <Stat label={m.dashboard.expectedCommission} value={formatAedCompact(d.commission.expected ?? 0, locale)} />
              <Stat label={m.dashboard.receivedCommission} value={formatAedCompact(d.commission.received ?? 0, locale)} />
            </StatGroup>
          ) : null}
          {can(user, "reviewKyc") ? (
            <StatGroup title={m.dashboard.groupCompliance} className="min-w-44 flex-1">
              <Stat label={m.dashboard.pendingKyc} value={d.pendingKyc.length} tone={d.pendingKyc.length > 0 ? "amber" : undefined} />
            </StatGroup>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title={m.dashboard.tasksDue}>
            {d.tasks.length === 0 ? (
              <Empty>{m.dashboard.nothingDue}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {d.tasks.map((t) => {
                  const href = t.leadId ? `${base}/leads/${t.leadId}` : t.dealId ? `${base}/deals/${t.dealId}` : t.contactId ? `${base}/contacts/${t.contactId}` : null;
                  return (
                    <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        {href ? <Link href={href} className="font-medium text-brand-700 hover:underline">{t.subject ?? m.enums.activityType[t.type]}</Link> : <span className="font-medium">{t.subject}</span>}
                        <div className="text-xs text-zinc-500">
                          {m.enums.activityType[t.type]}
                          {t.contactName ? ` · ${t.contactName}` : ""} ·{" "}
                          <span className={t.dueAt && t.dueAt < new Date() ? "font-medium text-red-700" : ""}>{t.dueAt ? formatDateTime(t.dueAt, locale) : ""}</span>
                        </div>
                      </div>
                      <ActionForm action={completeActivityAction} submitLabel={m.deals.markDone} submitVariant="ghost" inline>
                        <input type="hidden" name="activityId" value={t.id} />
                      </ActionForm>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {d.dealStats ? (
            <Card title={m.dashboard.dealsByStage}>
              {d.stageCounts.length === 0 ? (
                <Empty>{m.common.noResults}</Empty>
              ) : (
                <div className="space-y-4">
                  {(["secondary", "offplan"] as const).map((type) => {
                    const rows = STAGE_FLOW[type].map((stage) => ({ stage, n: Number(d.stageCounts.find((s) => s.dealType === type && s.stage === stage)?.n ?? 0) })).filter((r) => r.n > 0);
                    if (rows.length === 0) return null;
                    return (
                      <div key={type}>
                        <h3 className="mb-1 text-xs font-semibold uppercase text-zinc-500">{m.enums.dealType[type]}</h3>
                        <ul className="space-y-1 text-sm">
                          {rows.map((r) => (
                            <li key={r.stage} className="flex items-center gap-2">
                              <span className="w-44 shrink-0 truncate">{m.enums.dealStage[r.stage]}</span>
                              <span className="h-2 rounded-full bg-brand-600" style={{ width: `${(r.n / maxStage) * 60}%` }} />
                              <span className="text-zinc-600">{r.n}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
              {d.recentDeals.length > 0 ? (
                <div className="mt-4 border-t border-zinc-100 pt-3">
                  <h3 className="mb-2 text-xs font-semibold uppercase text-zinc-500">{m.dashboard.recentDeals}</h3>
                  <ul className="space-y-1 text-sm">
                    {d.recentDeals.map((deal) => (
                      <li key={deal.id} className="flex items-center justify-between gap-2">
                        <Link href={`${base}/deals/${deal.id}`} className="text-brand-700 hover:underline" dir="ltr">{deal.reference}</Link>
                        <span className="flex items-center gap-2">
                          <span className="text-zinc-600">{deal.agreedPrice ? formatAed(deal.agreedPrice, locale) : ""}</span>
                          <Badge tone={dealTone(deal.stage)}>{m.enums.dealStage[deal.stage]}</Badge>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
          ) : null}

          {can(user, "reviewKyc") ? (
            <Card title={m.dashboard.pendingKyc}>
              {d.pendingKyc.length === 0 ? (
                <Empty>{m.dashboard.nothingDue}</Empty>
              ) : (
                <ul className="divide-y divide-zinc-100 text-sm">
                  {d.pendingKyc.map((k) => (
                    <li key={k.id} className="flex justify-between gap-2 py-2">
                      <Link href={`${base}/contacts/${k.contactId}`} className="font-medium text-brand-700 hover:underline">{k.fullName}</Link>
                      <span className="text-xs text-zinc-500">{m.enums.cddLevel[k.cddLevel]} · {formatDateTime(k.createdAt, locale)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {can(user, "reviewKyc") && d.amlReports.length > 0 ? (
            <Card title={m.dashboard.amlReports}>
              <ul className="space-y-4 text-sm">
                {d.amlReports.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      {r.dealId ? <Link href={`${base}/deals/${r.dealId}`} className="font-medium text-brand-700 hover:underline" dir="ltr">{r.dealReference}</Link> : null} {r.reason}
                    </div>
                    <FormDrawer label={m.dashboard.goamlReference} title={m.dashboard.amlReports} description={r.reason} size="md">
                      <ActionForm action={resolveAmlReportAction} submitLabel={m.common.save}>
                        <input type="hidden" name="reportId" value={r.id} />
                        <TextField name="goamlReference" label={m.dashboard.goamlReference} dir="ltr" />
                        <CheckboxField name="notRequired" label={m.dashboard.notRequired} />
                      </ActionForm>
                    </FormDrawer>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card title={m.dashboard.expiringDocs}>
            {d.expiringIds.length === 0 ? (
              <Empty>{m.dashboard.nothingDue}</Empty>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {d.expiringIds.map((doc) => (
                  <li key={doc.id} className="flex justify-between gap-2 py-2">
                    <Link href={`${base}/contacts/${doc.contactId}`} className="text-brand-700 hover:underline">{doc.fullName}</Link>
                    <span className={doc.expiryDate && doc.expiryDate < d.today ? "font-medium text-red-700" : "text-amber-700"}>
                      {m.enums.idDocType[doc.docType]} · {doc.expiryDate ? formatDay(doc.expiryDate, locale) : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {can(user, "manageListings") ? (
            <Card title={m.dashboard.expiringPermits}>
              {d.expiringListings.length === 0 ? (
                <Empty>{m.dashboard.nothingDue}</Empty>
              ) : (
                <ul className="divide-y divide-zinc-100 text-sm">
                  {d.expiringListings.map((l) => (
                    <li key={l.id} className="flex justify-between gap-2 py-2">
                      <Link href={`${base}/listings/${l.id}`} className="text-brand-700 hover:underline">
                        <span dir="ltr">{l.reference}</span> {[l.buildingName, l.unitNumber].filter(Boolean).join(" ")}
                      </Link>
                      <span className="text-xs text-amber-700">
                        {l.permitExpiry ? `${m.listings.permit} ${formatDay(l.permitExpiry, locale)}` : ""}
                        {l.sellerAgreementExpiry ? ` · ${m.listings.formA} ${formatDay(l.sellerAgreementExpiry, locale)}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
