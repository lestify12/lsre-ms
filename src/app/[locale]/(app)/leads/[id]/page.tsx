import Link from "next/link";
import { notFound } from "next/navigation";
import { assignLeadAction, changeLeadStatusAction, deleteLeadAction, takeLeadAction, updateLeadRequirementsAction } from "@/actions/leads";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { CallsTable } from "@/components/calls-table";
import { ActivityCard } from "@/components/records/activity-card";
import { Alert, Badge, Card, DescriptionList, LinkButton, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { daysBetween, formatAed, formatDateTime, formatNumber } from "@/lib/format";
import { listCalls } from "@/lib/services/calls";
import { listSmsThreads } from "@/lib/services/sms";
import { LeadTexts } from "@/components/sms-thread";
import { canAccessLead, getLead, leadAssignmentHistory } from "@/lib/services/leads";
import { listCommunities } from "@/lib/services/locations";
import { listAssignableUsers } from "@/lib/services/users";
import { leadTone } from "@/lib/tones";
import { RequirementFields } from "../requirement-fields";
import { RenameClient } from "../rename-client";

export default async function LeadPage({ params }: PageProps<"/[locale]/leads/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const lead = await getLead(user, id);
  if (!lead) notFound();
  const [canEdit, communities, history, assignable, calls, texts] = await Promise.all([
    canAccessLead(user, id, "write"),
    listCommunities(),
    leadAssignmentHistory(id),
    can(user, "assignLeads") ? listAssignableUsers(user, { anyTeam: true }) : Promise.resolve([]),
    listCalls(user, { leadId: id, limit: 20 }),
    listSmsThreads(user, { leadId: id, limit: 10 }),
  ]);
  const inPool = lead.status === "in_pool";
  const isOpen = !["converted", "lost", "in_pool"].includes(lead.status);
  const idleDays = daysBetween(lead.lastActivityAt ?? lead.assignedAt ?? lead.createdAt, new Date());
  const name = locale === "ar" && lead.fullNameAr ? lead.fullNameAr : lead.fullName;
  const whatsapp = (lead.whatsappPhone ?? lead.primaryPhone)?.replace(/\D/g, "");
  const dealType = lead.leadType === "offplan_buyer" ? "offplan" : "secondary";
  const range = (min: string | number | null, max: string | number | null, show: (v: string | number) => string) =>
    min === null && max === null ? "—" : min !== null && max !== null && String(min) !== String(max) ? `${show(min)} – ${show(max)}` : show((min ?? max)!);
  const wantedCommunities = communities.filter((c) => lead.communityIds?.includes(c.id)).map((c) => (locale === "ar" && c.nameAr ? c.nameAr : c.name));

  return (
    <>
      <PageHeader
        title={name}
        badges={
          <>
            <Badge tone={leadTone(lead.status)}>{m.enums.leadStatus[lead.status]}</Badge>
            <Badge>{m.enums.leadType[lead.leadType]}</Badge>
            {canEdit ? <RenameClient leadId={lead.id} fullName={lead.fullName} fullNameAr={lead.fullNameAr} m={m} /> : null}
          </>
        }
        subtitle={`${m.leads.assignedTo}: ${lead.ownerName ?? m.common.unassigned}${lead.teamName ? ` · ${lead.teamName}` : ""}`}
        actions={
          <>
            {inPool ? (
              <ActionForm action={takeLeadAction} submitLabel={m.leads.takeFromPool}>
                <input type="hidden" name="leadId" value={lead.id} />
              </ActionForm>
            ) : null}
            {!inPool && canEdit && (lead.whatsappPhone ?? lead.primaryPhone) ? (
              <LinkButton variant="secondary" href={`/${locale}/whatsapp?lead=${lead.id}`}>
                {m.social.chatButton}
              </LinkButton>
            ) : null}
            {isOpen && canEdit && can(user, "manageDeals") ? (
              <LinkButton href={`/${locale}/deals/new?type=${dealType}&leadId=${lead.id}`}>{m.leads.convert}</LinkButton>
            ) : null}
            {can(user, "manageSettings") ? (
              <ActionForm action={deleteLeadAction} inline submitLabel={m.leads.deleteLead} submitVariant="ghost" confirm={m.leads.deleteLeadConfirm}>
                <input type="hidden" name="leadId" value={lead.id} />
                <input type="hidden" name="locale" value={locale} />
              </ActionForm>
            ) : null}
          </>
        }
      />
      {isOpen && idleDays >= 2 ? (
        <div className="mb-4">
          <Alert tone="amber">{fmt(m.leads.noActivityWarning, { days: idleDays })}</Alert>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={m.leads.contact}>
            <DescriptionList
              items={[
                { label: m.common.name, value: <Link className="text-brand-700 hover:underline" href={`/${locale}/contacts/${lead.contactId}`}>{name}</Link> },
                { label: m.common.phone, value: lead.primaryPhone ? <a href={`tel:${lead.primaryPhone}`} dir="ltr" className="text-brand-700">{lead.primaryPhone}</a> : "—" },
                { label: m.common.whatsapp, value: whatsapp ? <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="text-brand-700" dir="ltr">wa.me/{whatsapp}</a> : "—" },
                { label: m.common.email, value: lead.email },
                { label: m.leads.source, value: `${m.enums.leadSource[lead.source]}${lead.sourceReference ? ` · ${lead.sourceReference}` : ""}` },
                { label: m.common.createdAt, value: formatDateTime(lead.createdAt, locale) },
              ]}
            />
            {lead.enquiry ? (
              <div className="mt-3 border-t border-zinc-100 pt-3">
                <div className="text-xs font-medium text-zinc-500">{m.leads.enquiry}</div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-800">{lead.enquiry}</p>
              </div>
            ) : null}
          </Card>
          <Card
            title={m.leads.requirements}
            actions={
              canEdit ? (
                <FormDrawer label={m.common.edit} title={`${m.leads.requirements} · ${name}`} size="xl">
                  <ActionForm action={updateLeadRequirementsAction} submitLabel={m.common.save}>
                    <input type="hidden" name="leadId" value={lead.id} />
                    <RequirementFields m={m} locale={locale} communities={communities} r={lead} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: m.leads.budget, value: range(lead.budgetMin, lead.budgetMax, (v) => formatAed(v, locale)) },
                { label: m.leads.bedrooms, value: range(lead.bedroomsMin, lead.bedroomsMax, (v) => (Number(v) === 0 ? m.listings.studio : formatNumber(v, locale))) },
                { label: m.leads.propertyTypes, value: lead.propertyTypes?.length ? lead.propertyTypes.map((t) => m.enums.propertyType[t]).join(", ") : "—" },
                { label: m.leads.communities, value: wantedCommunities.length ? wantedCommunities.join(", ") : "—" },
                { label: m.leads.finance, value: lead.finance ? m.enums.finance[lead.finance] : "—" },
                { label: m.leads.wantsReady, value: lead.wantsReady ? m.common.yes : m.common.no },
                { label: m.leads.wantsOffplan, value: lead.wantsOffplan ? m.common.yes : m.common.no },
                { label: m.leads.purpose, value: lead.purpose || "—" },
              ]}
            />
          </Card>
          {calls.length > 0 ? (
            <Card title={m.calls.leadCalls}>
              <CallsTable calls={calls} locale={locale} m={m} showClient={false} canDelete={user.role === "admin"} />
            </Card>
          ) : null}
          {texts.length > 0 ? (
            <Card title={m.calls.textsLead}>
              <LeadTexts threads={texts} locale={locale} m={m} />
            </Card>
          ) : null}
          <ActivityCard target={{ leadId: lead.id }} m={m} locale={locale} canLog={!inPool && canEdit} whatsappPhone={lead.whatsappPhone ?? lead.primaryPhone} />
        </div>
        <div className="space-y-6">
          {!inPool && canEdit ? (
            <Card
              title={m.common.status}
              actions={
                <FormDrawer label={m.leads.changeStatus} size="md">
                  <ActionForm action={changeLeadStatusAction} submitLabel={m.common.save}>
                    <input type="hidden" name="leadId" value={lead.id} />
                    <SelectField
                      name="status"
                      label={m.common.status}
                      defaultValue={lead.status}
                      options={(["new", "contacted", "qualified", "viewing", "negotiating", "converted", "lost"] as const).map((s) => ({
                        value: s,
                        label: m.enums.leadStatus[s],
                      }))}
                    />
                    <TextField name="lostReason" label={m.leads.lostReason} defaultValue={lead.lostReason ?? ""} />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <Badge tone={leadTone(lead.status)}>{m.enums.leadStatus[lead.status]}</Badge>
              {lead.lostReason ? (
                <p className="mt-2 text-sm text-zinc-700">
                  <span className="text-zinc-500">{m.leads.lostReason}:</span> {lead.lostReason}
                </p>
              ) : null}
            </Card>
          ) : null}
          {can(user, "assignLeads") ? (
            <Card
              title={m.leads.assignedTo}
              actions={
                <FormDrawer label={m.leads.assign} size="md">
                  <ActionForm action={assignLeadAction} submitLabel={m.leads.assign}>
                    <input type="hidden" name="leadId" value={lead.id} />
                    <SelectField
                      name="assignTo"
                      label={m.leads.assignTo}
                      defaultValue={lead.ownerUserId ?? "auto"}
                      options={[
                        { value: "auto", label: m.leads.autoAssign },
                        { value: "pool", label: m.leads.pool },
                        ...assignable.map((u) => ({ value: u.id, label: u.teamName ? `${u.fullName} (${u.teamName})` : u.fullName })),
                      ]}
                    />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <p className="text-sm text-zinc-800">
                {lead.ownerName ?? (inPool ? m.leads.pool : m.common.unassigned)}
                {lead.teamName ? <span className="text-zinc-500"> · {lead.teamName}</span> : null}
              </p>
              {history.length > 0 ? (
                <div className="mt-4 border-t border-zinc-100 pt-3">
                  <h3 className="mb-2 text-xs font-semibold uppercase text-zinc-500">{m.leads.history}</h3>
                  <ul className="space-y-1 text-xs text-zinc-600">
                    {history.map((h) => (
                      <li key={h.id}>
                        {formatDateTime(h.createdAt, locale)}: {h.toName ?? m.leads.pool} ({h.reason.replace(/_/g, " ")})
                        {h.byName ? ` · ${h.byName}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
