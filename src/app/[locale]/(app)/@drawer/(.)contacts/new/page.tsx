import { RouteDrawer } from "@/components/drawer";
import { getI18n } from "@/i18n/server";
import { NewContactForm } from "../../../contacts/new/new-contact-form";

/** Opened from the list: the form in a drawer, the list stays behind it. */
export default async function Drawer() {
  const { m } = await getI18n();

  return (
    <RouteDrawer title={m.contacts.new} size="lg">
      <NewContactForm />
    </RouteDrawer>
  );
}
