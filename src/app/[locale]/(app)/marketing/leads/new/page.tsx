import { createMarketingLeadAction } from "@/actions/marketing";
import { ActionForm, FieldGrid, SelectField, TextAreaField } from "@/components/form";
import { Card, LinkButton, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { propertyOptions } from "@/lib/services/marketing/campaigns";
import { assignableUsers } from "@/lib/services/marketing/common";
import { campaignOptions } from "@/lib/services/marketing/content";
import { MARKETING_LEAD_SOURCES } from "@/lib/services/marketing/leads";
import { DuplicateConfirm } from "../_duplicate-confirm";
import { LeadFields } from "../_fields";

export default async function NewSocialLeadPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewMarketing")) return <NoAccess message={m.common.noAccess} />;
  const t = m.marketing.leads;
  const [campaigns, props, agents] = await Promise.all([campaignOptions(), propertyOptions(), assignableUsers(user)]);
  return (
    <>
      <PageHeader title={t.new} subtitle={t.subtitle} actions={<LinkButton href={`/${locale}/marketing/leads`} variant="secondary">{m.marketing.back}</LinkButton>} />
      <Card>
        <ActionForm action={createMarketingLeadAction} submitLabel={t.new}>
          <input type="hidden" name="locale" value={locale} />
          <LeadFields m={m} options={{ campaigns, ...props }} />
          <FieldGrid cols={3}>
            <SelectField name="source" label={t.leadSource} defaultValue="manual" options={MARKETING_LEAD_SOURCES.map((s) => ({ value: s, label: m.marketing.enums.source[s] }))} />
            <SelectField
              name="assignedUserId"
              label={t.assignTo}
              placeholder={t.keepUnassigned}
              defaultValue={agents.some((a) => a.id === user.id) ? user.id : ""}
              options={agents.map((a) => ({ value: a.id, label: a.fullName }))}
            />
            <TextAreaField name="note" label={t.firstNote} rows={1} />
          </FieldGrid>
          <DuplicateConfirm label={t.duplicateConfirm} />
        </ActionForm>
      </Card>
    </>
  );
}
