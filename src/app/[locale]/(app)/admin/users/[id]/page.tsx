import { notFound } from "next/navigation";
import Link from "next/link";
import { setUserActiveAction, updateUserAction } from "@/actions/admin";
import { ActionForm } from "@/components/form";
import { DocumentsCard } from "@/components/records/documents-card";
import { Badge, Card, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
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

  return (
    <>
      <PageHeader
        title={u.fullName}
        subtitle={u.email}
        badges={u.isActive ? <Badge tone="green">{m.admin.active}</Badge> : <Badge tone="red">{m.admin.deactivated}</Badge>}
        actions={<Link href={`/${locale}/admin/audit?userId=${u.id}`} className="text-sm text-teal-700 hover:underline">{m.nav.auditLog}</Link>}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title={m.common.edit} className="lg:col-span-2">
          <ActionForm action={updateUserAction} submitLabel={m.common.save} successMessage={m.common.saved}>
            <input type="hidden" name="userId" value={u.id} />
            <UserFields m={m} teams={teams} tiers={tiers} u={u} />
          </ActionForm>
        </Card>
        <div className="space-y-6">
          {u.id !== actor.id ? (
            <Card title={u.isActive ? m.admin.deactivate : m.admin.reactivate}>
              <p className="mb-3 text-sm text-slate-600">{u.isActive ? m.admin.deactivateHint : m.admin.reactivateHint}</p>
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
