import { createContactAction } from "@/actions/contacts";
import { ActionForm } from "@/components/form";
import { NoAccess } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { ContactFields } from "../contact-fields";
import { DuplicateConfirm } from "../duplicate-confirm";

/** The new-contact form: on its own page, or in a drawer over the contacts list. */
export async function NewContactForm() {
  const { locale, m } = await getI18n();
  if (!(await requirePermission("manageContacts"))) return <NoAccess message={m.common.noAccess} />;
  return (
    <ActionForm action={createContactAction} submitLabel={m.common.create}>
      <input type="hidden" name="locale" value={locale} />
      <ContactFields m={m} locale={locale} />
      <DuplicateConfirm />
    </ActionForm>
  );
}
