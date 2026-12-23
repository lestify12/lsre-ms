import Link from "next/link";
import { importDldProjectsAction } from "@/actions/projects";
import { ActionForm, SelectField } from "@/components/form";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { DldFileField } from "./dld-file";

export default async function ImportDldProjectsPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const t = m.projects;
  if (!can(user, "manageSettings")) return <NoAccess message={m.common.noAccess} />;
  return (
    <>
      <PageHeader
        title={t.dldTitle}
        subtitle={t.dldSubtitle}
        actions={
          <Link href={`/${locale}/projects`} className="text-sm font-medium text-brand-700 hover:underline">
            ← {t.title}
          </Link>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <ActionForm action={importDldProjectsAction} submitLabel={t.dldSubmit}>
              <input type="hidden" name="locale" value={locale} />
              <DldFileField label={t.dldFile} readingLabel={t.dldReading} keptLabel={t.dldKept} noColumnsLabel={t.dldNoColumns} />
              <SelectField
                name="mode"
                label={t.dldMode}
                defaultValue="check"
                options={[
                  { value: "check", label: t.dldCheck },
                  { value: "import", label: t.dldDoImport },
                ]}
              />
            </ActionForm>
          </Card>
        </div>
        <Card>
          <ol className="space-y-3 text-sm leading-6 text-zinc-700">
            <li>{t.dldStep1}</li>
            <li>{t.dldStep2}</li>
            <li>{t.dldStep3}</li>
          </ol>
        </Card>
      </div>
    </>
  );
}
