import { RouteDrawer } from "@/components/drawer";
import { getI18n } from "@/i18n/server";
import { NewSocialLeadForm } from "../../../../marketing/leads/new/new-social-lead-form";

/** Opened from the list: the form in a drawer, the list stays behind it. */
export default async function Drawer() {
  const { m } = await getI18n();

  return (
    <RouteDrawer title={m.marketing.leads.new} size="lg">
      <NewSocialLeadForm />
    </RouteDrawer>
  );
}
