import { createProjectAction } from "@/actions/projects";
import { ActionForm } from "@/components/form";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { searchParam } from "@/lib/search-params";
import { listCommunities } from "@/lib/services/locations";
import { listDevelopers } from "@/lib/services/projects";
import { ProjectFields } from "../project-fields";

export default async function NewProjectPage({ searchParams }: PageProps<"/[locale]/projects/new">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageProjects");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const developerId = searchParam(await searchParams, "developerId");
  const [developers, communities] = await Promise.all([listDevelopers(), listCommunities()]);

  return (
    <>
      <PageHeader title={m.projects.new} />
      <Card>
        <ActionForm action={createProjectAction} submitLabel={m.common.create}>
          <input type="hidden" name="locale" value={locale} />
          <ProjectFields m={m} locale={locale} developers={developers} communities={communities} developerId={developerId} />
        </ActionForm>
      </Card>
    </>
  );
}
