import { RouteDrawer } from "@/components/drawer";
import { getI18n } from "@/i18n/server";
import { NewListingForm } from "../../../listings/new/new-listing-form";

/** Opened from the list: the form in a drawer, the list stays behind it. */
export default async function Drawer() {
  const { m } = await getI18n();

  return (
    <RouteDrawer title={m.listings.new} size="xl">
      <NewListingForm />
    </RouteDrawer>
  );
}
