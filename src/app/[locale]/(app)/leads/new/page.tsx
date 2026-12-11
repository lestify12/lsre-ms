import { createLeadAction } from "@/actions/leads";
import { ContactPicker } from "@/components/contact-picker";
import { ActionForm, FieldGrid, SelectField, TextField } from "@/components/form";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { searchParam } from "@/lib/search-params";
import { canAccessContact } from "@/lib/services/contacts";
import { listCommunities } from "@/lib/services/locations";
import { listAssignableUsers } from "@/lib/services/users";
import { DuplicateConfirm } from "../../contacts/duplicate-confirm";
import { RequirementFields } from "../requirement-fields";

export default async function NewLeadPage({ searchParams }: PageProps<"/[locale]/leads/new">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageLeads");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const contactId = searchParam(await searchParams, "contactId");
  const [communities, assignable, initialContact] = await Promise.all([
    listCommunities(),
    can(user, "assignLeads") ? listAssignableUsers(user) : Promise.resolve([]),
    contactId && (await canAccessContact(user, contactId, "write"))
      ? getDb().selectFrom("contacts").select(["id", "fullName", "primaryPhone", "email"]).where("id", "=", contactId).executeTakeFirst()
      : Promise.resolve(undefined),
  ]);

  return (
    <>
      <PageHeader title={m.leads.new} />
      <ActionForm action={createLeadAction} submitLabel={m.common.create} className="space-y-6">
        <input type="hidden" name="locale" value={locale} />
        <Card title={m.leads.contact}>
          <div className="space-y-4">
            <ContactPicker name="contactId" label={m.leads.existingContact} initial={initialContact ?? null} />
            {!initialContact ? (
              <>
                <p className="text-sm font-medium text-slate-700">{m.leads.orNewContact}</p>
                <FieldGrid cols={3}>
                  <TextField name="newFullName" label={m.contacts.fullName} />
                  <TextField name="newPhone" label={m.common.phone} type="tel" dir="ltr" placeholder="+971 5x xxx xxxx" />
                  <TextField name="newEmail" label={m.common.email} type="email" dir="ltr" />
                </FieldGrid>
                <DuplicateConfirm />
              </>
            ) : null}
          </div>
        </Card>
        <Card title={m.common.details}>
          <FieldGrid cols={3}>
            <SelectField name="leadType" label={m.leads.leadType} required options={Object.entries(m.enums.leadType).map(([value, label]) => ({ value, label }))} />
            <SelectField name="source" label={m.leads.source} required placeholder={m.common.select} options={Object.entries(m.enums.leadSource).map(([value, label]) => ({ value, label }))} />
            <TextField name="sourceReference" label={m.leads.sourceReference} />
            {can(user, "assignLeads") ? (
              <SelectField
                name="assignTo"
                label={m.leads.assignTo}
                defaultValue="auto"
                options={[
                  { value: "auto", label: m.leads.autoAssign },
                  { value: "me", label: `${user.fullName} (${m.common.you})` },
                  { value: "pool", label: m.leads.pool },
                  ...assignable.filter((u) => u.id !== user.id).map((u) => ({ value: u.id, label: u.teamName ? `${u.fullName} (${u.teamName})` : u.fullName })),
                ]}
              />
            ) : null}
          </FieldGrid>
        </Card>
        <Card title={m.leads.requirements}>
          <RequirementFields m={m} locale={locale} communities={communities} />
        </Card>
      </ActionForm>
    </>
  );
}
