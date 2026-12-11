import { createDealAction } from "@/actions/deals";
import { ContactPicker } from "@/components/contact-picker";
import { ActionForm, DateField, FieldGrid, NumberField, SelectField, TextField } from "@/components/form";
import { Card, LinkButton, NoAccess, PageHeader, cn } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import type { DealType } from "@/lib/db-types";
import { formatAed } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { canAccessLead } from "@/lib/services/leads";
import { listListingsForDeal } from "@/lib/services/listings";
import { listPaymentPlans, listProjects, listUnitsForDeal } from "@/lib/services/projects";
import { listAssignableUsers } from "@/lib/services/users";

export default async function NewDealPage({ searchParams }: PageProps<"/[locale]/deals/new">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageDeals");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const type: DealType = searchParam(sp, "type") === "offplan" ? "offplan" : "secondary";
  const leadId = searchParam(sp, "leadId");
  const listingId = searchParam(sp, "listingId");
  const projectId = searchParam(sp, "projectId");
  const db = getDb();

  const lead =
    leadId && (await canAccessLead(user, leadId, "write"))
      ? await db
          .selectFrom("leads")
          .innerJoin("contacts", "contacts.id", "leads.contactId")
          .select(["leads.id", "contacts.id as contactId", "contacts.fullName", "contacts.primaryPhone", "contacts.email", "leads.finance"])
          .where("leads.id", "=", leadId)
          .executeTakeFirst()
      : undefined;
  const [listings, projects, units, plans, agents] = await Promise.all([
    type === "secondary" ? listListingsForDeal() : Promise.resolve([]),
    type === "offplan" ? listProjects() : Promise.resolve([]),
    type === "offplan" && projectId ? listUnitsForDeal(projectId) : Promise.resolve([]),
    type === "offplan" && projectId ? listPaymentPlans(projectId) : Promise.resolve([]),
    can(user, "assignLeads") ? listAssignableUsers(user) : Promise.resolve([]),
  ]);
  const base = `/${locale}/deals/new`;
  const keep = (extra: Record<string, string>) =>
    `${base}?${new URLSearchParams(Object.entries({ leadId, ...extra }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <PageHeader title={type === "offplan" ? m.deals.newOffplan : m.deals.newSecondary} />
      <nav className="mb-4 flex gap-1 rounded-lg bg-slate-100 p-1 text-sm sm:w-fit">
        {(["secondary", "offplan"] as const).map((t) => (
          <LinkButton key={t} href={keep({ type: t })} variant={t === type ? "primary" : "ghost"} size="sm" className={cn(t !== type && "text-slate-600")}>
            {m.enums.dealType[t]}
          </LinkButton>
        ))}
      </nav>

      {type === "offplan" ? (
        <Card className="mb-6">
          <form action={base} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="type" value="offplan" />
            {leadId ? <input type="hidden" name="leadId" value={leadId} /> : null}
            <label className="text-sm">
              <span className="mb-1 block font-medium text-slate-700">{m.deals.project}</span>
              <select name="projectId" defaultValue={projectId ?? ""} className="h-9 min-w-64 rounded-md border border-slate-300 px-2 text-sm">
                <option value="">{m.common.select}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} · {p.developerName} ({p.availableCount})</option>
                ))}
              </select>
            </label>
            <button className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm">{m.deals.chooseProject}</button>
          </form>
        </Card>
      ) : null}

      {type === "secondary" || projectId ? (
        <ActionForm action={createDealAction} submitLabel={m.common.create} className="space-y-6">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="type" value={type} />
          {lead ? <input type="hidden" name="leadId" value={lead.id} /> : null}
          <Card title={m.deals.property}>
            {type === "secondary" ? (
              <SelectField
                name="listingId"
                label={m.deals.listing}
                required
                placeholder={m.common.select}
                defaultValue={listingId ?? ""}
                options={listings.map((l) => ({
                  value: l.id,
                  label: `${l.reference} · ${[l.buildingName, l.unitNumber].filter(Boolean).join(" ") || l.communityName} · ${formatAed(l.askingPrice, locale)}`,
                }))}
              />
            ) : (
              <FieldGrid>
                <SelectField
                  name="projectUnitId"
                  label={m.deals.unit}
                  required
                  placeholder={units.length ? m.common.select : m.deals.noUnits}
                  options={units.map((u) => ({
                    value: u.id,
                    label: `${u.unitNumber} · ${m.enums.propertyType[u.propertyType]}${u.bedrooms !== null ? ` ${u.bedrooms === 0 ? m.listings.studio : `${u.bedrooms} ${m.listings.br}`}` : ""} · ${formatAed(u.price, locale)}${u.status === "on_hold" ? ` (${m.enums.inventoryStatus.on_hold})` : ""}`,
                  }))}
                />
                <SelectField
                  name="paymentPlanId"
                  label={m.deals.paymentPlan}
                  placeholder={m.common.select}
                  options={plans.filter((p) => p.isActive).map((p) => ({ value: p.id, label: p.name }))}
                />
              </FieldGrid>
            )}
          </Card>
          <Card title={m.deals.buyer}>
            <ContactPicker
              name="buyerContactId"
              label={m.deals.buyer}
              initial={lead ? { id: lead.contactId, fullName: lead.fullName, primaryPhone: lead.primaryPhone, email: lead.email } : null}
            />
            <p className="mt-2 text-xs text-slate-500">{m.deals.buyerLaterHint}</p>
          </Card>
          <Card title={m.common.details}>
            <FieldGrid cols={3}>
              <NumberField name="agreedPrice" label={m.deals.agreedPrice} hint={m.deals.priceDefaultHint} />
              <SelectField
                name="finance"
                label={m.deals.finance}
                placeholder={m.common.select}
                defaultValue={lead?.finance ?? ""}
                options={Object.entries(m.enums.finance).map(([value, label]) => ({ value, label }))}
              />
              <TextField name="mortgageBank" label={m.deals.mortgageBank} />
              <DateField name="expectedCloseDate" label={m.deals.expectedClose} />
              {agents.length > 0 ? (
                <SelectField
                  name="primaryAgentId"
                  label={m.deals.primaryAgent}
                  defaultValue={user.id}
                  options={[{ value: user.id, label: `${user.fullName} (${m.common.you})` }, ...agents.filter((a) => a.id !== user.id).map((a) => ({ value: a.id, label: a.fullName }))]}
                />
              ) : null}
            </FieldGrid>
          </Card>
          <Card title={m.deals.coBroker}>
            <p className="mb-3 text-xs text-slate-500">{m.deals.coBrokerHint}</p>
            <FieldGrid cols={4}>
              <TextField name="coBrokerName" label={m.deals.coBrokerName} />
              <TextField name="coBrokerOrn" label={m.deals.coBrokerOrn} dir="ltr" />
              <TextField name="coBrokerAgentBrn" label={m.deals.coBrokerAgentBrn} dir="ltr" />
              <SelectField
                name="coBrokerSide"
                label={m.deals.coBrokerSide}
                placeholder={m.common.select}
                options={[
                  { value: "buyer", label: m.deals.buyer },
                  { value: "seller", label: m.enums.dealPartyRole.seller },
                ]}
              />
            </FieldGrid>
          </Card>
        </ActionForm>
      ) : null}
    </>
  );
}
