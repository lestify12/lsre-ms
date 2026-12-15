import { RouteDrawer } from "@/components/drawer";
import { getI18n } from "@/i18n/server";
import { searchParam } from "@/lib/search-params";
import { NewProjectForm } from "../../../projects/new/new-project-form";

/** Opened from the list: the form in a drawer, the list stays behind it. */
export default async function Drawer({ searchParams }: PageProps<"/[locale]/projects/new">) {
  const { m } = await getI18n();
  const developerId = searchParam(await searchParams, "developerId");
  return (
    <RouteDrawer title={m.projects.new} size="lg">
      <NewProjectForm developerId={developerId} />
    </RouteDrawer>
  );
}
