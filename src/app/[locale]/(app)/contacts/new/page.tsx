import { Card, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { NewContactForm } from "./new-contact-form";

export default async function NewContactPage() {
  const { m } = await getI18n();
  return (
    <>
      <PageHeader title={m.contacts.new} />
      <Card>
        <NewContactForm />
      </Card>
    </>
  );
}
