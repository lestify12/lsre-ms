import Link from "next/link";
import { notFound } from "next/navigation";
import {
  archiveMarketingLeadAction,
  assignMarketingLeadAction,
  convertMarketingLeadAction,
  followUpAction,
  leadNoteAction,
  leadTagAction,
  logLeadContactAction,
  marketingLeadStatusAction,
  removeLeadNoteAction,
  updateMarketingLeadAction,
} from "@/actions/marketing";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form";
import { Alert, Badge, Card, DescriptionList, LinkButton, NoAccess, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { SocialPlatform } from "@/lib/db-types";
import { DomainError } from "@/lib/errors";
import { formatAed, formatDateTime } from "@/lib/format";
import { propertyOptions } from "@/lib/services/marketing/campaigns";
import { assignableUsers } from "@/lib/services/marketing/common";
import { campaignOptions } from "@/lib/services/marketing/content";
import { CONVERTIBLE, getMarketingLead, MARKETING_LEAD_STATUSES, type MarketingLeadSource } from "@/lib/services/marketing/leads";
import { listTeams } from "@/lib/services/users";
import { marketingLeadTone, priorityTone } from "@/lib/tones";
import { ActivityList, DemoBadge, NotesCard, PlatformTag, TagsCard, toDubaiInput } from "../../_ui";
import { LeadFields } from "../_fields";

const LEAD_TYPES = ["secondary_buyer", "secondary_seller", "offplan_buyer", "investor", "tenant"] as const;

export default async function SocialLeadPage({ params }: PageProps<"/[locale]/marketing/leads/[id]">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewMarketing")) return <NoAccess message={m.common.noAccess} />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let lead;
  try {
    lead = await getMarketingLead(user, id);
  } catch (err) {
    if (err instanceof DomainError) return <NoAccess message={m.common.noAccess} />;
    throw err;
  }
  if (!lead) notFound();

  const mk = m.marketing;
  const t = mk.leads;
  const closed = lead.status === "converted" || lead.status === "lost";
  const [campaigns, props, agents, teams] = await Promise.all([campaignOptions(), propertyOptions(), assignableUsers(user), listTeams()]);
  const hidden = { leadId: lead.id };
  const hiddenInputs = <input type="hidden" name="leadId" value={lead.id} />;
  const budget =
    lead.budgetMin || lead.budgetMax
      ? [lead.budgetMin ? formatAed(lead.budgetMin, locale) : null, lead.budgetMax ? formatAed(lead.budgetMax, locale) : null].filter(Boolean).join(" – ")
      : null;
  const overdue = lead.nextFollowUpAt && new Date(lead.nextFollowUpAt).getTime() <= new Date().getTime() && !closed;

  return (
    <>
      <PageHeader
        title={lead.fullName}
        subtitle={`${lead.reference} · ${mk.enums.source[lead.source as MarketingLeadSource] ?? lead.source}`}
        badges={
          <>
            <Badge tone={marketingLeadTone(lead.status)}>{mk.enums.leadStatus[lead.status]}</Badge>
            <Badge tone={priorityTone(lead.priority)}>{mk.enums.priority[lead.priority]}</Badge>
            {lead.isDemo ? <DemoBadge m={m} /> : null}
          </>
        }
        actions={
          <>
            <LinkButton href={`/${locale}/marketing/leads`} variant="secondary">{mk.back}</LinkButton>
            {lead.convertedLeadId ? <LinkButton href={`/${locale}/leads/${lead.convertedLeadId}`}>{t.convertedTo}</LinkButton> : null}
          </>
        }
      />

      {lead.duplicates.length > 0 ? (
        <div className="mb-4">
          <Alert tone="amber">
            <strong>{t.possibleDuplicates}.</strong> {t.possibleDuplicatesHint}{" "}
            {lead.duplicates.map((d, i) => (
              <span key={d.id}>
                {i > 0 ? ", " : ""}
                <Link href={`/${locale}/marketing/leads/${d.id}`} className="underline">{`${d.reference} ${d.fullName}`}</Link>
              </span>
            ))}
          </Alert>
        </div>
      ) : null}
      {overdue ? (
        <div className="mb-4">
          <Alert tone="amber">{fmt(t.followUpDue, { date: formatDateTime(lead.nextFollowUpAt, locale) })}{lead.followUpNote ? ` — ${lead.followUpNote}` : ""}</Alert>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <Card
            title={t.details}
            actions={
              !closed ? (
                <FormDrawer label={t.editDetails} title={`${t.editDetails} · ${lead.fullName}`} size="xl">
                  <ActionForm action={updateMarketingLeadAction} submitLabel={t.save}>
                    {hiddenInputs}
                    <LeadFields m={m} options={{ campaigns, ...props }} values={lead} followUp={false} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: t.phone, value: lead.phone ? <span dir="ltr">{lead.phone}</span> : null },
                { label: t.email, value: lead.email ? <span dir="ltr">{lead.email}</span> : null },
                { label: t.instagram, value: lead.instagramUsername ? <span dir="ltr">@{lead.instagramUsername}</span> : null },
                { label: t.facebook, value: lead.facebookProfile },
                { label: t.interestedProperty, value: lead.interestedProperty },
                { label: t.location, value: lead.propertyLocation },
                { label: t.listing, value: lead.listingReference ? <Link className="underline" href={`/${locale}/listings/${lead.listingId}`}>{`${lead.listingReference}${lead.listingTitle ? ` · ${lead.listingTitle}` : ""}`}</Link> : null },
                { label: t.project, value: lead.projectName },
                { label: t.budget, value: budget },
                { label: t.bedrooms, value: lead.bedrooms ?? null },
                { label: t.timeline, value: lead.timeline ? mk.enums.timeline[lead.timeline] : null },
                { label: t.campaign, value: lead.campaignReference ? <Link className="underline" href={`/${locale}/marketing/campaigns/${lead.campaignId}`}>{`${lead.campaignReference} · ${lead.campaignName}`}</Link> : null },
                { label: t.assigned, value: lead.assigneeName ?? mk.unassigned },
                { label: t.lastContact, value: lead.lastContactAt ? formatDateTime(lead.lastContactAt, locale) : null },
                { label: t.nextFollowUp, value: lead.nextFollowUpAt ? formatDateTime(lead.nextFollowUpAt, locale) : null },
                { label: t.createdBy, value: `${lead.createdByName ?? mk.system} · ${formatDateTime(lead.createdAt, locale)}` },
                ...(lead.status === "lost" && lead.lostReason ? [{ label: t.lostReason, value: lead.lostReason }] : []),
              ]}
            />
          </Card>

          <Card title={t.socialAccounts}>
            {lead.accounts.length === 0 ? (
              <p className="text-sm text-zinc-500">{t.noSocialAccounts}</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {lead.accounts.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <PlatformTag platform={a.platform as SocialPlatform} m={m} />
                    <span className="font-medium text-zinc-900">{a.displayName}</span>
                    {a.username ? <span className="text-zinc-500" dir="ltr">@{a.username}</span> : null}
                    {a.phone ? (
                      <span className="flex items-center gap-1.5">
                        <span dir="ltr" className="text-zinc-700">{a.phone}</span>
                        {a.phoneVerified ? null : <span title={mk.notVerifiedHint}><Badge tone="amber">{mk.notVerified}</Badge></span>}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={t.conversations}>
            {lead.conversations.length === 0 ? (
              <p className="text-sm text-zinc-500">{t.noConversations}</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {lead.conversations.map((c) => (
                  <li key={c.id} className="py-2">
                    <Link href={`/${locale}/marketing/inbox?c=${c.id}`} className="flex items-center gap-2 text-sm hover:underline">
                      <PlatformTag platform={c.platform as SocialPlatform} m={m} iconOnly />
                      <span dir="auto" className="min-w-0 flex-1 truncate text-zinc-800">{c.lastMessagePreview ?? "—"}</span>
                      <Badge tone={c.status === "open" ? "blue" : "gray"}>{mk.enums.conversationStatus[c.status]}</Badge>
                      <span className="text-xs whitespace-nowrap text-zinc-500">{c.lastMessageAt ? formatDateTime(c.lastMessageAt, locale) : ""}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <NotesCard notes={lead.notes} m={m} locale={locale} addAction={leadNoteAction} removeAction={removeLeadNoteAction} hidden={hidden} userId={user.id} canRemoveAny={can(user, "manageAllMarketingContent")} />

          <Card title={t.activity}>
            <ActivityList items={lead.activity} m={m} locale={locale} />
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {!closed ? (
            <Card
              title={t.changeStatus}
              actions={
                <FormDrawer label={t.updateStatus} size="md">
                  <ActionForm action={marketingLeadStatusAction} submitLabel={t.updateStatus}>
                    {hiddenInputs}
                    <SelectField
                      name="status"
                      label={t.changeStatus}
                      defaultValue={lead.status}
                      options={MARKETING_LEAD_STATUSES.filter((s) => s !== "converted").map((s) => ({ value: s, label: mk.enums.leadStatus[s] }))}
                    />
                    <TextField name="lostReason" label={t.lostReason} />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <Badge tone={marketingLeadTone(lead.status)}>{mk.enums.leadStatus[lead.status]}</Badge>
            </Card>
          ) : null}

          {!closed ? (
            <Card title={t.convertTitle}>
              {CONVERTIBLE.includes(lead.status) ? (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-500">{t.convertHint}</p>
                  <FormDrawer label={t.convert} description={t.convertHint} variant="primary" size="md">
                    <ActionForm action={convertMarketingLeadAction} submitLabel={t.convert}>
                      {hiddenInputs}
                      <input type="hidden" name="locale" value={locale} />
                      <SelectField name="leadType" label={t.leadType} options={LEAD_TYPES.map((v) => ({ value: v, label: m.enums.leadType[v] }))} />
                      <SelectField name="teamId" label={t.team} hint={t.teamHint} placeholder="—" options={teams.map((tm) => ({ value: tm.id, label: tm.name }))} />
                    </ActionForm>
                  </FormDrawer>
                </div>
              ) : (
                <p className="text-sm text-zinc-500">{t.convertNeedsQualified}</p>
              )}
            </Card>
          ) : null}

          {!closed && agents.length > 0 ? (
            <Card
              title={t.assigned}
              actions={
                <FormDrawer label={mk.assignTo} size="md">
                  <ActionForm action={assignMarketingLeadAction} submitLabel={mk.assign}>
                    {hiddenInputs}
                    <SelectField
                      name="assigneeId"
                      label={mk.assignTo}
                      defaultValue={lead.assignedUserId ?? "none"}
                      options={[{ value: "none", label: mk.unassigned }, ...agents.map((a) => ({ value: a.id, label: a.id === user.id ? `${a.fullName} (${mk.you})` : a.fullName }))]}
                    />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <p className="text-sm text-zinc-800">{lead.assigneeName ?? mk.unassigned}</p>
              {lead.assignments.length > 0 ? (
                <div className="mt-4 border-t border-zinc-100 pt-3">
                  <h3 className="mb-2 text-xs font-medium text-zinc-500">{t.assignmentHistory}</h3>
                  <ul className="space-y-1.5 text-xs text-zinc-600">
                    {lead.assignments.map((h) => (
                      <li key={h.id}>
                        {h.fromName ?? mk.unassigned} → {h.toName ?? mk.unassigned} · {fmt(mk.by, { name: h.byName ?? mk.system })} · {formatDateTime(h.createdAt, locale)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
          ) : null}

          {!closed ? (
            <Card
              title={t.followUpTitle}
              actions={
                <FormDrawer label={t.setFollowUp} title={t.followUpTitle} size="md">
                  <ActionForm action={followUpAction} submitLabel={t.setFollowUp}>
                    {hiddenInputs}
                    <TextField name="at" label={t.nextFollowUp} type="datetime-local" defaultValue={toDubaiInput(lead.nextFollowUpAt)} />
                    <TextField name="note" label={t.followUpNote} defaultValue={lead.followUpNote ?? ""} />
                    {lead.nextFollowUpAt ? <CheckboxField name="clear" label={t.clearFollowUp} /> : null}
                  </ActionForm>
                </FormDrawer>
              }
            >
              {lead.nextFollowUpAt ? (
                <div className="text-sm">
                  <p className={overdue ? "font-medium text-rose-700" : "text-zinc-800"}>{formatDateTime(lead.nextFollowUpAt, locale)}</p>
                  {lead.followUpNote ? <p className="mt-1 text-zinc-600">{lead.followUpNote}</p> : null}
                </div>
              ) : (
                <p className="text-sm text-zinc-500">{mk.none}</p>
              )}
            </Card>
          ) : null}

          {!closed ? (
            <Card
              title={t.lastContact}
              actions={
                <FormDrawer label={t.logContact} size="md">
                  <ActionForm action={logLeadContactAction} submitLabel={t.logContact}>
                    {hiddenInputs}
                    <TextAreaField name="note" label={t.logContactNote} rows={4} />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <p className="text-sm text-zinc-800">{lead.lastContactAt ? formatDateTime(lead.lastContactAt, locale) : mk.none}</p>
            </Card>
          ) : null}

          <TagsCard tags={lead.tags} m={m} action={leadTagAction} hidden={hidden} />

          {lead.status !== "converted" ? (
            <ActionForm action={archiveMarketingLeadAction} submitLabel={t.archive} submitVariant="danger" confirm={t.archiveConfirm}>
              {hiddenInputs}
              <input type="hidden" name="locale" value={locale} />
            </ActionForm>
          ) : null}
        </div>
      </div>
    </>
  );
}
