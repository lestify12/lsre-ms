import Link from "next/link";
import { notFound } from "next/navigation";
import { budgetChangeAction, campaignStepAction, cancelMarketingApprovalAction, decideMarketingApprovalAction, updateCampaignAction } from "@/actions/marketing";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, FieldGrid, NumberField, TextAreaField } from "@/components/form";
import { Alert, Badge, Card, DescriptionList, LinkButton, NoAccess, PageHeader, Stat, StatGroup } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { formatAed, formatDateTime, formatDay, formatNumber } from "@/lib/format";
import { canDecideMarketing } from "@/lib/services/marketing/approvals";
import { getCampaign, propertyOptions } from "@/lib/services/marketing/campaigns";
import { canViewContent } from "@/lib/services/marketing/content";
import { campaignTone, marketingLeadTone, postTone } from "@/lib/tones";
import { ActivityList, ApprovalTrail, DecisionForm, DemoBadge, DemoBanner } from "../../_ui";
import { CampaignFields } from "../_fields";

export default async function CampaignPage({ params }: PageProps<"/[locale]/marketing/campaigns/[id]">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!canViewContent(user)) return <NoAccess message={m.common.noAccess} />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let c;
  try {
    c = await getCampaign(user, id);
  } catch (err) {
    if (err instanceof DomainError) return <NoAccess message={m.common.noAccess} />;
    throw err;
  }
  if (!c) notFound();
  const mk = m.marketing;
  const t = mk.campaigns;
  const editable = c.canEdit && (c.status === "draft" || c.status === "rejected");
  const options = editable ? await propertyOptions() : null;
  const pending = c.approvals.find((a) => a.status === "pending");
  const canDecide = pending && pending.requestedBy !== user.id && canDecideMarketing(user, pending.kind, true);
  const hidden = (
    <>
      <input type="hidden" name="campaignId" value={c.id} />
      <input type="hidden" name="locale" value={locale} />
    </>
  );
  const step = (name: string, label: string, variant: "primary" | "secondary" | "danger" = "secondary", confirm?: string, hint?: string) => (
    <ActionForm action={campaignStepAction} submitLabel={label} submitVariant={variant} confirm={confirm} className="space-y-2">
      {hidden}
      <input type="hidden" name="step" value={name} />
      {hint ? <p className="text-xs text-zinc-500">{hint}</p> : null}
    </ActionForm>
  );
  const spend = Number(c.totals.spend);
  const leads = Number(c.totals.leads);
  const clicks = Number(c.totals.clicks);
  const hasResults = Number(c.totals.impressions) > 0;

  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={`${c.reference} · ${mk.enums.objective[c.objective]} · ${mk.enums.campaignPlatform[c.platform]}`}
        badges={
          <>
            <Badge tone={campaignTone(c.status)}>{mk.enums.campaignStatus[c.status]}</Badge>
            {c.totals.isDemo ? <DemoBadge m={m} /> : null}
          </>
        }
        actions={
          <>
            <LinkButton href={`/${locale}/marketing/campaigns`} variant="secondary">{mk.back}</LinkButton>
            {editable ? step("delete", mk.delete, "danger", mk.deleteConfirm) : null}
          </>
        }
      />

      {hasResults ? (
        <>
          {c.totals.isDemo ? <DemoBanner m={m} /> : null}
          <StatGroup title={t.results} className="mb-4">
            <Stat label={t.impressions} value={formatNumber(c.totals.impressions, locale)} />
            <Stat label={t.clicks} value={formatNumber(clicks, locale)} />
            <Stat label={t.leads} value={formatNumber(leads, locale)} note={clicks ? `${formatNumber((leads / clicks) * 100, locale, 1)}% ${mk.analytics.conversionNote}` : undefined} />
            <Stat label={t.spend} value={formatAed(spend, locale, 0)} note={fmt(t.daily, { amount: formatAed(c.dailyBudget, locale) })} />
            <Stat label={mk.analytics.costPerLead} value={leads ? formatAed(spend / leads, locale, 0) : "—"} />
          </StatGroup>
        </>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <Card
            title={t.details}
            actions={
              editable && options ? (
                <FormDrawer label={mk.edit} title={`${mk.edit} · ${c.name}`} description={t.editHint} size="xl">
                  <ActionForm action={updateCampaignAction} submitLabel={mk.leads.save}>
                    {hidden}
                    <CampaignFields m={m} options={options} values={c} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: t.budget, value: `${formatAed(c.totalBudget, locale)} · ${fmt(t.daily, { amount: formatAed(c.dailyBudget, locale) })}` },
                { label: t.dates, value: `${formatDay(c.startDate, locale)} – ${formatDay(c.endDate, locale)}` },
                { label: t.targetListing, value: c.listingReference ? <Link className="underline" href={`/${locale}/listings/${c.listingId}`}>{`${c.listingReference}${c.listingTitle ? ` · ${c.listingTitle}` : ""}`}</Link> : null },
                { label: t.targetProject, value: c.projectName },
                { label: t.targetProperty, value: c.targetProperty },
                { label: t.createdBy, value: `${c.createdByName} · ${formatDateTime(c.createdAt, locale)}` },
                { label: t.approvedBy, value: c.approvedByName ? `${c.approvedByName} · ${formatDateTime(c.approvedAt, locale)}` : null },
                { label: t.externalId, value: c.externalCampaignId ? <span dir="ltr">{c.externalCampaignId} <Badge tone="gray">{mk.simulated}</Badge></span> : null },
              ]}
            />
            {c.audience ? (
              <div className="mt-4 border-t border-zinc-100 pt-3">
                <div className="text-xs text-zinc-500">{t.audience}</div>
                <p dir="auto" className="mt-0.5 text-sm whitespace-pre-line text-zinc-900">{c.audience}</p>
              </div>
            ) : null}
          </Card>

          <Card title={t.campaignLeads}>
            {c.leads.length === 0 ? (
              <p className="text-sm text-zinc-500">{t.noLeads}</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {c.leads.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 py-2 text-sm">
                    <Link href={`/${locale}/marketing/leads/${l.id}`} className="w-24 font-medium hover:underline">{l.reference}</Link>
                    <span className="min-w-0 flex-1 truncate">{l.fullName}</span>
                    <Badge tone={marketingLeadTone(l.status)}>{mk.enums.leadStatus[l.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={t.campaignPosts}>
            {c.posts.length === 0 ? (
              <p className="text-sm text-zinc-500">{t.noPosts}</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {c.posts.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                    <Link href={`/${locale}/marketing/posts/${p.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{p.title}</Link>
                    <span className="text-xs text-zinc-500">{p.scheduledAt ? formatDateTime(p.scheduledAt, locale) : ""}</span>
                    <Badge tone={postTone(p.status)}>{mk.enums.postStatus[p.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={t.activity}>
            <ActivityList items={c.activity} m={m} locale={locale} />
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card title={t.actions}>
            <div className="space-y-3">
              {pending ? (
                <>
                  <p className="text-sm text-zinc-600">
                    {t.waiting} <span className="text-zinc-500">({mk.enums.approvalKind[pending.kind]})</span>
                  </p>
                  {canDecide ? <DecisionForm approvalId={pending.id} m={m} action={decideMarketingApprovalAction} /> : null}
                  {pending.requestedBy === user.id ? (
                    <ActionForm action={cancelMarketingApprovalAction} submitLabel={mk.approvals.withdraw} submitVariant="secondary" confirm={mk.approvals.withdrawConfirm}>
                      <input type="hidden" name="approvalId" value={pending.id} />
                    </ActionForm>
                  ) : null}
                </>
              ) : null}
              {c.canEdit && (c.status === "draft" || c.status === "rejected") ? (
                <FormDrawer label={mk.submitForApproval} title={`${mk.submitForApproval} · ${c.name}`} variant="primary" size="md">
                  <ActionForm action={campaignStepAction} submitLabel={mk.submitForApproval}>
                    {hidden}
                    <input type="hidden" name="step" value="submit" />
                    <TextAreaField name="note" label={mk.submitNote} rows={4} />
                  </ActionForm>
                </FormDrawer>
              ) : null}
              {c.canEdit && c.status === "approved" ? step("activate", t.activate, "primary", undefined, t.activateHint) : null}
              {c.canEdit && c.status === "active" ? step("pause", t.pause) : null}
              {c.canEdit && c.status === "paused" ? step("activate", t.resume, "primary") : null}
              {c.canEdit && (c.status === "active" || c.status === "paused") ? step("complete", t.complete, "secondary", t.completeConfirm) : null}
              {!c.canEdit && !pending ? <p className="text-sm text-zinc-500">{mk.enums.campaignStatus[c.status]}</p> : null}
            </div>
          </Card>

          {c.canEdit && ["approved", "active", "paused"].includes(c.status) && !pending ? (
            <Card
              title={t.budget}
              actions={
                <FormDrawer label={t.budgetChange} description={t.budgetChangeHint} size="md">
                  <ActionForm action={budgetChangeAction} submitLabel={t.requestChange}>
                    <input type="hidden" name="campaignId" value={c.id} />
                    <FieldGrid cols={2}>
                      <NumberField name="dailyBudget" label={t.dailyBudget} required defaultValue={String(Number(c.dailyBudget))} />
                      <NumberField name="totalBudget" label={t.totalBudget} required defaultValue={String(Number(c.totalBudget))} />
                    </FieldGrid>
                    <TextAreaField name="note" label={mk.submitNote} rows={3} />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <p className="text-sm text-zinc-800">{`${formatAed(c.totalBudget, locale)} · ${fmt(t.daily, { amount: formatAed(c.dailyBudget, locale) })}`}</p>
              <p className="mt-1 text-xs text-zinc-500">{t.budgetChangeHint}</p>
            </Card>
          ) : null}

          {c.status === "rejected" && c.approvals[0]?.decisionComment ? <Alert tone="red">{c.approvals[0].decisionComment}</Alert> : null}

          <Card title={t.approvals}>
            <ApprovalTrail approvals={c.approvals} m={m} locale={locale} empty={mk.posts.noApprovals} />
          </Card>
        </div>
      </div>
    </>
  );
}
