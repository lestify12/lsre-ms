import { createContactAction } from "@/actions/contacts";
import { ActionForm } from "@/components/form";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { ContactFields } from "../contact-fields";
import { DuplicateConfirm } from "../duplicate-confirm";

export default async function NewContactPage() {
  const { locale, m } = await getI18n();
  if (!(await requirePermission("manageContacts"))) return <NoAccess message={m.common.noAccess} />;
  return (
    <>
      <PageHeader title={m.contacts.new} />
      <Card>
        <ActionForm action={createContactAction} submitLabel={m.common.create}>
          <input type="hidden" name="locale" value={locale} />
          <ContactFields m={m} locale={locale} />
          <DuplicateConfirm />
        </ActionForm>
      </Card>
    </>
  );
}
