import { DateField, FieldGrid, SelectField, TextField } from "@/components/form";
import type { Messages } from "@/i18n/messages";
import type { getUser } from "@/lib/services/admin";

type User = NonNullable<Awaited<ReturnType<typeof getUser>>>;

export function UserFields({
  m,
  teams,
  tiers,
  u,
}: {
  m: Messages;
  teams: { id: string; name: string }[];
  tiers: { id: string; name: string; agentSharePct: string }[];
  u?: User;
}) {
  return (
    <FieldGrid cols={3}>
      <TextField name="fullName" label={m.admin.fullName} required defaultValue={u?.fullName ?? ""} />
      <TextField name="fullNameAr" label={m.admin.fullNameAr} dir="rtl" defaultValue={u?.fullNameAr ?? ""} />
      <TextField name="email" label={m.common.email} type="email" dir="ltr" required defaultValue={u?.email ?? ""} hint={m.admin.emailHint} />
      <TextField name="phone" label={m.common.phone} type="tel" dir="ltr" defaultValue={u?.phone ?? ""} />
      <SelectField name="role" label={m.admin.role} defaultValue={u?.role ?? "agent"} options={Object.entries(m.enums.userRole).map(([value, label]) => ({ value, label }))} />
      <SelectField name="teamId" label={m.common.team} placeholder={m.common.none} defaultValue={u?.teamId ?? ""} options={teams.map((t) => ({ value: t.id, label: t.name }))} />
      <SelectField
        name="commissionTierId"
        label={m.admin.commissionTier}
        placeholder={m.common.none}
        defaultValue={u?.commissionTierId ?? ""}
        options={tiers.map((t) => ({ value: t.id, label: `${t.name} (${Number(t.agentSharePct)}%)` }))}
      />
      <TextField name="brn" label={m.admin.brn} dir="ltr" defaultValue={u?.brn ?? ""} hint={m.admin.brnHint} />
      <DateField name="brnExpiry" label={m.admin.brnExpiry} defaultValue={u?.brnExpiry ?? ""} />
      <TextField name="languages" label={m.admin.languages} hint={m.admin.languagesHint} defaultValue={u?.languages.join(", ") ?? ""} />
    </FieldGrid>
  );
}
