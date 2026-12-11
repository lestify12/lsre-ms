import { saveTeamAction, saveTierAction } from "@/actions/admin";
import { ActionForm, NumberField, SelectField, TextField } from "@/components/form";
import { Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { listTeamsWithMembers, listTiers, listUsers } from "@/lib/services/admin";

export default async function TeamsPage() {
  const { m } = await getI18n();
  const user = await requirePermission("manageUsers");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const [teams, tiers, users] = await Promise.all([listTeamsWithMembers(), listTiers(), listUsers()]);
  const managers = users.filter((u) => ["sales_manager", "management", "admin"].includes(u.role)).map((u) => ({ value: u.id, label: u.fullName }));

  return (
    <>
      <PageHeader title={m.admin.teamsTitle} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title={m.admin.teamsTitle}>
          <div className="space-y-4">
            {teams.map((t) => (
              <ActionForm key={t.id} action={saveTeamAction} submitLabel={m.common.save} submitVariant="secondary" inline successMessage={m.common.saved}>
                <input type="hidden" name="id" value={t.id} />
                <TextField name="name" label={`${m.admin.teamName} · ${t.memberCount} ${m.admin.members}`} defaultValue={t.name} />
                <SelectField name="managerId" label={m.admin.manager} placeholder={m.common.none} defaultValue={t.managerId ?? ""} options={managers} />
              </ActionForm>
            ))}
            <div className="border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-sm font-semibold text-slate-700">{m.admin.newTeam}</h3>
              <ActionForm action={saveTeamAction} submitLabel={m.common.add} inline resetOnSuccess>
                <TextField name="name" label={m.admin.teamName} />
                <SelectField name="managerId" label={m.admin.manager} placeholder={m.common.none} options={managers} />
              </ActionForm>
            </div>
          </div>
        </Card>
        <Card title={m.admin.tiers}>
          <div className="space-y-4">
            {tiers.map((t) => (
              <ActionForm key={t.id} action={saveTierAction} submitLabel={m.common.save} submitVariant="secondary" inline successMessage={m.common.saved}>
                <input type="hidden" name="id" value={t.id} />
                <TextField name="name" label={m.admin.tierName} defaultValue={t.name} />
                <NumberField name="agentSharePct" label={m.admin.agentSharePct} defaultValue={t.agentSharePct} />
              </ActionForm>
            ))}
            <div className="border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-sm font-semibold text-slate-700">{m.admin.newTier}</h3>
              <ActionForm action={saveTierAction} submitLabel={m.common.add} inline resetOnSuccess>
                <TextField name="name" label={m.admin.tierName} />
                <NumberField name="agentSharePct" label={m.admin.agentSharePct} />
              </ActionForm>
            </div>
            <p className="text-xs text-slate-500">{m.admin.tiersHint}</p>
          </div>
        </Card>
      </div>
    </>
  );
}
