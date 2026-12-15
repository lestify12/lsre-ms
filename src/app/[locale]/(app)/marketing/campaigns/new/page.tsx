import { Card, LinkButton, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { NewCampaignForm } from "./new-campaign-form";

export default async function NewCampaignPage() {
  const { locale, m } = await getI18n();
  const t = m.marketing.campaigns;
  return (
    <>
      <PageHeader title={t.new} subtitle={t.subtitle} actions={<LinkButton href={`/${locale}/marketing/campaigns`} variant="secondary">{m.marketing.back}</LinkButton>} />
      <Card>
        <NewCampaignForm />
      </Card>
    </>
  );
}
