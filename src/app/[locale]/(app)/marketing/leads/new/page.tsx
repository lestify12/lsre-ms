import { Card, LinkButton, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { NewSocialLeadForm } from "./new-social-lead-form";

export default async function NewSocialLeadPage() {
  const { locale, m } = await getI18n();
  const t = m.marketing.leads;
  return (
    <>
      <PageHeader title={t.new} subtitle={t.subtitle} actions={<LinkButton href={`/${locale}/marketing/leads`} variant="secondary">{m.marketing.back}</LinkButton>} />
      <Card>
        <NewSocialLeadForm />
      </Card>
    </>
  );
}
