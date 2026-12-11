import Link from "next/link";
import { notFound } from "next/navigation";
import { assignLeadAction, changeLeadStatusAction, takeLeadAction, updateLeadRequirementsAction } from "@/actions/leads";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { ActivityCard } from "@/components/records/activity-card";
import { Alert, Badge, Card, DescriptionList, LinkButton, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { daysBetween, formatDateTime } from "@/lib/format";
import { canAccessLead, getLead, leadAssignmentHistory } from "@/lib/services/leads";
import { listCommunities } from "@/lib/services/locations";
import { listAssignableUsers } from "@/lib/services/users";
import { leadTone } from "@/lib/tones";
import { RequirementFields } from "../requirement-fields";

export default async function LeadPage({ params }: PageProps<"/[locale]/leads/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const lead = await getLead(user, id);
  if (!lead) notFound();
  const [canEdit, communities, history, assignable] = await Promise.all([
    canAccessLead(user, id, "write"),
    listCommunities(),
    leadAssignmentHistory(id),
    can(user, "assignLeads") ? listAssignableUsers(user, { anyTeam: true }) : Promise.resolve([]),
  ]);
  const inPool = lead.status === "in_pool";
  const isOpen = !["converted", "lost", "in_pool"].includes(lead.status);
  const idleDays = daysBetween(lead.lastActivityAt ?? lead.assignedAt ?? lead.createdAt, new Date());
  const name = locale === "ar" && lead.fullNameAr ? lead.fullNameAr : lead.fullName;
  const whatsapp = (lead.whatsappPhone ?? lead.primaryPhone)?.replace(/\D/g, "");
  const dealType = lead.leadType === "offplan_buyer" ? "offplan" : "secondary";

  return (
    <>
      <PageHeader
        title={name}
        badges={
          <>
            <Badge tone={leadTone(lead.status)}>{m.enums.leadStatus[lead.status]}</Badge>
            <Badge>{m.enums.leadType[lead.leadType]}</Badge>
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
            {isOpen && canEdit && can(user, "manageDeals") ? (
              <LinkButton href={`/${locale}/deals/new?type=${dealType}&leadId=${lead.id}`}>{m.leads.convert}</LinkButton>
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
                { label: m.common.name, value: <Link className="text-teal-700 hover:underline" href={`/${locale}/contacts/${lead.contactId}`}>{name}</Link> },
                { label: m.common.phone, value: lead.primaryPhone ? <a href={`tel:${lead.primaryPhone}`} dir="ltr" className="text-teal-700">{lead.primaryPhone}</a> : "—" },
                { label: m.common.whatsapp, value: whatsapp ? <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="text-teal-700" dir="ltr">wa.me/{whatsapp}</a> : "—" },
                { label: m.common.email, value: lead.email },
                { label: m.leads.source, value: `${m.enums.leadSource[lead.source]}${lead.sourceReference ? ` · ${lead.sourceReference}` : ""}` },
                { label: m.common.createdAt, value: formatDateTime(lead.createdAt, locale) },
              ]}
            />
            {lead.enquiry ? (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <div className="text-xs font-medium text-slate-500">{m.leads.enquiry}</div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{lead.enquiry}</p>
              </div>
            ) : null}
          </Card>
          <Card title={m.leads.requirements}>
            {canEdit ? (
              <ActionForm action={updateLeadRequirementsAction} submitLabel={m.common.save} successMessage={m.common.saved}>
                <input type="hidden" name="leadId" value={lead.id} />
                <RequirementFields m={m} locale={locale} communities={communities} r={lead} />
              </ActionForm>
            ) : (
              <fieldset disabled className="space-y-4">
                <RequirementFields m={m} locale={locale} communities={communities} r={lead} />
              </fieldset>
            )}
          </Card>
          <ActivityCard target={{ leadId: lead.id }} m={m} locale={locale} canLog={!inPool && canEdit} whatsappPhone={lead.whatsappPhone ?? lead.primaryPhone} />
        </div>
        <div className="space-y-6">
          {!inPool && canEdit ? (
            <Card title={m.leads.changeStatus}>
              <ActionForm action={changeLeadStatusAction} submitLabel={m.common.save} successMessage={m.common.saved}>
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
            </Card>
          ) : null}
          {can(user, "assignLeads") ? (
            <Card title={m.leads.assign}>
              <ActionForm action={assignLeadAction} submitLabel={m.leads.assign} successMessage={m.common.saved}>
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
              {history.length > 0 ? (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">{m.leads.history}</h3>
                  <ul className="space-y-1 text-xs text-slate-600">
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
