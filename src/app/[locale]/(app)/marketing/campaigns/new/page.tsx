import { createCampaignAction } from "@/actions/marketing";
import { ActionForm, TextAreaField } from "@/components/form";
import { buttonClass, Card, LinkButton, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { propertyOptions } from "@/lib/services/marketing/campaigns";
import { CampaignFields } from "../_fields";

export default async function NewCampaignPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "manageMarketingContent")) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const t = mk.campaigns;
  const options = await propertyOptions();
  return (
    <>
      <PageHeader title={t.new} subtitle={t.subtitle} actions={<LinkButton href={`/${locale}/marketing/campaigns`} variant="secondary">{mk.back}</LinkButton>} />
      <Card>
        <ActionForm action={createCampaignAction}>
          <input type="hidden" name="locale" value={locale} />
          <CampaignFields m={m} options={options} />
          <TextAreaField name="note" label={mk.submitNote} rows={2} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="submit" name="intent" value="draft" className={buttonClass("secondary")}>{mk.saveDraft}</button>
            <button type="submit" name="intent" value="submit" className={buttonClass("primary")}>{mk.submitForApproval}</button>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
