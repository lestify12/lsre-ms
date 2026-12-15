import { createProjectAction } from "@/actions/projects";
import { ActionForm } from "@/components/form";
import { NoAccess } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { listCommunities } from "@/lib/services/locations";
import { listDevelopers } from "@/lib/services/projects";
import { ProjectFields } from "../project-fields";

/** The new-project form: on its own page, or in a drawer over the projects list. */
export async function NewProjectForm({ developerId }: { developerId?: string }) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageProjects");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const [developers, communities] = await Promise.all([listDevelopers(), listCommunities()]);
  return (
    <ActionForm action={createProjectAction} submitLabel={m.common.create}>
      <input type="hidden" name="locale" value={locale} />
      <ProjectFields m={m} locale={locale} developers={developers} communities={communities} developerId={developerId} />
    </ActionForm>
  );
}
