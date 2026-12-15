import { saveTeamAction, saveTierAction } from "@/actions/admin";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, NumberField, SelectField, TextField } from "@/components/form";
import { Card, Empty, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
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
        <Card
          title={m.admin.teamsTitle}
          actions={
            <FormDrawer label={m.admin.newTeam} size="md">
              <ActionForm action={saveTeamAction} submitLabel={m.common.add}>
                <TextField name="name" label={m.admin.teamName} />
                <SelectField name="managerId" label={m.admin.manager} placeholder={m.common.none} options={managers} />
              </ActionForm>
            </FormDrawer>
          }
        >
          {teams.length === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{m.admin.teamName}</Th>
                  <Th>{m.admin.manager}</Th>
                  <Th>{m.admin.members}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {teams.map((t) => (
                  <tr key={t.id}>
                    <Td className="font-medium text-zinc-900">{t.name}</Td>
                    <Td>{t.managerName ?? "—"}</Td>
                    <Td>{t.memberCount}</Td>
                    <Td className="text-end">
                      <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${t.name}`} size="md">
                        <ActionForm action={saveTeamAction} submitLabel={m.common.save}>
                          <input type="hidden" name="id" value={t.id} />
                          <TextField name="name" label={`${m.admin.teamName} · ${t.memberCount} ${m.admin.members}`} defaultValue={t.name} />
                          <SelectField name="managerId" label={m.admin.manager} placeholder={m.common.none} defaultValue={t.managerId ?? ""} options={managers} />
                        </ActionForm>
                      </FormDrawer>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <Card
          title={m.admin.tiers}
          actions={
            <FormDrawer label={m.admin.newTier} description={m.admin.tiersHint} size="md">
              <ActionForm action={saveTierAction} submitLabel={m.common.add}>
                <TextField name="name" label={m.admin.tierName} />
                <NumberField name="agentSharePct" label={m.admin.agentSharePct} />
              </ActionForm>
            </FormDrawer>
          }
        >
          {tiers.length === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{m.admin.tierName}</Th>
                  <Th>{m.admin.agentSharePct}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {tiers.map((t) => (
                  <tr key={t.id}>
                    <Td className="font-medium text-zinc-900">{t.name}</Td>
                    <Td>{Number(t.agentSharePct)}%</Td>
                    <Td className="text-end">
                      <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${t.name}`} description={m.admin.tiersHint} size="md">
                        <ActionForm action={saveTierAction} submitLabel={m.common.save}>
                          <input type="hidden" name="id" value={t.id} />
                          <TextField name="name" label={m.admin.tierName} defaultValue={t.name} />
                          <NumberField name="agentSharePct" label={m.admin.agentSharePct} defaultValue={t.agentSharePct} />
                        </ActionForm>
                      </FormDrawer>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <p className="mt-3 text-xs text-zinc-500">{m.admin.tiersHint}</p>
        </Card>
      </div>
    </>
  );
}
