import { notFound } from "next/navigation";
import Link from "next/link";
import { setUserActiveAction, updateUserAction } from "@/actions/admin";
import { FormDrawer } from "@/components/drawer";
import { ActionForm } from "@/components/form";
import { DocumentsCard } from "@/components/records/documents-card";
import { Badge, Card, DescriptionList, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { formatDay } from "@/lib/format";
import { getUser, listTiers } from "@/lib/services/admin";
import { listTeams } from "@/lib/services/users";
import { UserFields } from "../user-fields";

export default async function UserPage({ params }: PageProps<"/[locale]/admin/users/[id]">) {
  const { id } = await params;
  const { locale, m } = await getI18n();
  const actor = await requirePermission("manageUsers");
  if (!actor) return <NoAccess message={m.common.noAccess} />;
  const u = await getUser(id);
  if (!u) notFound();
  const [teams, tiers] = await Promise.all([listTeams(), listTiers()]);
  const tier = tiers.find((t) => t.id === u.commissionTierId);

  return (
    <>
      <PageHeader
        title={u.fullName}
        subtitle={u.email}
        badges={u.isActive ? <Badge tone="green">{m.admin.active}</Badge> : <Badge tone="red">{m.admin.deactivated}</Badge>}
        actions={<Link href={`/${locale}/admin/audit?userId=${u.id}`} className="text-sm text-brand-700 hover:underline">{m.nav.auditLog}</Link>}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          title={m.common.details}
          className="lg:col-span-2"
          actions={
            <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${u.fullName}`} size="xl">
              <ActionForm action={updateUserAction} submitLabel={m.common.save}>
                <input type="hidden" name="userId" value={u.id} />
                <UserFields m={m} teams={teams} tiers={tiers} u={u} />
              </ActionForm>
            </FormDrawer>
          }
        >
          <DescriptionList
            items={[
              { label: m.admin.fullName, value: u.fullName },
              { label: m.admin.fullNameAr, value: u.fullNameAr ? <span dir="rtl">{u.fullNameAr}</span> : "—" },
              { label: m.common.email, value: <span dir="ltr">{u.email}</span> },
              { label: m.common.phone, value: u.phone ? <span dir="ltr">{u.phone}</span> : "—" },
              { label: m.admin.role, value: m.enums.userRole[u.role] },
              { label: m.common.team, value: teams.find((t) => t.id === u.teamId)?.name ?? "—" },
              { label: m.admin.commissionTier, value: tier ? `${tier.name} (${Number(tier.agentSharePct)}%)` : "—" },
              { label: m.admin.brn, value: u.brn ? <span dir="ltr">{u.brn}</span> : "—" },
              { label: m.admin.brnExpiry, value: u.brnExpiry ? formatDay(u.brnExpiry, locale) : "—" },
              { label: m.admin.languages, value: u.languages.length ? u.languages.join(", ") : "—" },
            ]}
          />
        </Card>
        <div className="space-y-6">
          {u.id !== actor.id ? (
            <Card title={u.isActive ? m.admin.deactivate : m.admin.reactivate}>
              <p className="mb-3 text-sm text-zinc-600">{u.isActive ? m.admin.deactivateHint : m.admin.reactivateHint}</p>
              <ActionForm
                action={setUserActiveAction}
                submitLabel={u.isActive ? m.admin.deactivate : m.admin.reactivate}
                submitVariant={u.isActive ? "danger" : "primary"}
                confirm={u.isActive ? m.admin.deactivateHint : undefined}
              >
                <input type="hidden" name="userId" value={u.id} />
                {!u.isActive ? <input type="hidden" name="isActive" value="on" /> : null}
              </ActionForm>
            </Card>
          ) : null}
          <DocumentsCard ownerType="user" ownerId={u.id} m={m} locale={locale} canUpload types={["emirates_id", "passport", "visa", "other"]} />
        </div>
      </div>
    </>
  );
}
