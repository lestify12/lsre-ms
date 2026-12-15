import { createCampaignAction } from "@/actions/marketing";
import { ActionForm, FormActions, TextAreaField } from "@/components/form";
import { buttonClass, NoAccess } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { propertyOptions } from "@/lib/services/marketing/campaigns";
import { CampaignFields } from "../_fields";

/** The new-campaign form: on its own page, or in a drawer over the campaigns list. */
export async function NewCampaignForm() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "manageMarketingContent")) return <NoAccess message={m.common.noAccess} />;
  const mk = m.marketing;
  const options = await propertyOptions();
  return (
    <ActionForm action={createCampaignAction}>
      <input type="hidden" name="locale" value={locale} />
      <CampaignFields m={m} options={options} />
      <TextAreaField name="note" label={mk.submitNote} rows={2} />
      <FormActions>
        <button type="submit" name="intent" value="draft" className={buttonClass("secondary")}>{mk.saveDraft}</button>
        <button type="submit" name="intent" value="submit" className={buttonClass("primary")}>{mk.submitForApproval}</button>
      </FormActions>
    </ActionForm>
  );
}
