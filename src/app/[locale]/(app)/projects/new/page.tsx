import { Card, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { searchParam } from "@/lib/search-params";
import { NewProjectForm } from "./new-project-form";

export default async function NewProjectPage({ searchParams }: PageProps<"/[locale]/projects/new">) {
  const { m } = await getI18n();
  const developerId = searchParam(await searchParams, "developerId");
  return (
    <>
      <PageHeader title={m.projects.new} />
      <Card>
        <NewProjectForm developerId={developerId} />
      </Card>
    </>
  );
}
