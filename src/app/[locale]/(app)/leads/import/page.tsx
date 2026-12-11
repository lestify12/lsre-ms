import { importLeadsAction } from "@/actions/leads";
import { ActionForm, FileField, SelectField } from "@/components/form";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { listTeams } from "@/lib/services/users";

const COLUMNS = ["name", "phone", "email", "source", "type", "reference", "listing_reference", "budget", "bedrooms", "notes"];

export default async function ImportLeadsPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "importLeads")) return <NoAccess message={m.common.noAccess} />;
  const teams = user.role === "sales_manager" ? [] : await listTeams();

  return (
    <>
      <PageHeader title={m.leadImport.title} subtitle={m.leadImport.subtitle} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <ActionForm action={importLeadsAction} submitLabel={m.leadImport.submit} resetOnSuccess>
              <input type="hidden" name="locale" value={locale} />
              <FileField name="file" label={m.leadImport.file} accept=".csv,text/csv" required />
              <div className="grid gap-3 sm:grid-cols-3">
                <SelectField
                  name="defaultSource"
                  label={m.leadImport.defaultSource}
                  required
                  defaultValue="other"
                  options={Object.entries(m.enums.leadSource).map(([value, label]) => ({ value, label }))}
                />
                {teams.length > 0 ? (
                  <SelectField name="teamId" label={m.leadImport.team} placeholder={m.leadImport.noTeam} options={teams.map((t) => ({ value: t.id, label: t.name }))} />
                ) : null}
                <SelectField
                  name="mode"
                  label={m.leadImport.routing}
                  defaultValue="pool"
                  options={[
                    { value: "pool", label: m.leadImport.toPool },
                    { value: "auto", label: m.leadImport.roundRobin },
                  ]}
                />
              </div>
            </ActionForm>
          </Card>
        </div>
        <Card title={m.leadImport.formatTitle}>
          <p className="text-sm text-slate-700">{m.leadImport.formatHint}</p>
          <code className="mt-2 block overflow-x-auto rounded bg-slate-50 p-2 text-xs" dir="ltr">{COLUMNS.join(",")}</code>
          <ul className="mt-3 list-disc space-y-1 ps-5 text-xs text-slate-600">
            <li>{m.leadImport.ruleRequired}</li>
            <li>{m.leadImport.ruleMatch}</li>
            <li>{m.leadImport.ruleDuplicate}</li>
            <li>{m.leadImport.ruleListing}</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
