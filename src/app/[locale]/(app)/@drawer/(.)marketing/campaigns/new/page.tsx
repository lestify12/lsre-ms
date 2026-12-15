import { RouteDrawer } from "@/components/drawer";
import { getI18n } from "@/i18n/server";
import { NewCampaignForm } from "../../../../marketing/campaigns/new/new-campaign-form";

/** Opened from the list: the form in a drawer, the list stays behind it. */
export default async function Drawer() {
  const { m } = await getI18n();

  return (
    <RouteDrawer title={m.marketing.campaigns.new} size="xl">
      <NewCampaignForm />
    </RouteDrawer>
  );
}
