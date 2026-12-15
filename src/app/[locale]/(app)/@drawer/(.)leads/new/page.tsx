import { RouteDrawer } from "@/components/drawer";
import { getI18n } from "@/i18n/server";
import { searchParam } from "@/lib/search-params";
import { NewLeadForm } from "../../../leads/new/new-lead-form";

/** Opened from the list: the form in a drawer, the list stays behind it. */
export default async function Drawer({ searchParams }: PageProps<"/[locale]/leads/new">) {
  const { m } = await getI18n();
  const contactId = searchParam(await searchParams, "contactId");
  return (
    <RouteDrawer title={m.leads.new} size="xl">
      <NewLeadForm contactId={contactId} />
    </RouteDrawer>
  );
}
