import Link from "next/link";
import { createUserAction } from "@/actions/admin";
import { ActionForm } from "@/components/form";
import { Badge, Card, ExpiryBadge, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { todayInDubai } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listTiers, listUsers } from "@/lib/services/admin";
import { listTeams } from "@/lib/services/users";
import { UserFields } from "./user-fields";

export default async function UsersPage({ searchParams }: PageProps<"/[locale]/admin/users">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageUsers");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const q = searchParam(sp, "q");
  const showInactive = searchParam(sp, "inactive") === "1";
  const [users, teams, tiers] = await Promise.all([listUsers({ q, showInactive }), listTeams(), listTiers()]);
  const today = todayInDubai();
  const expiryLabels = { expired: m.common.expired, expiresSoon: m.common.expiresSoon, valid: m.common.valid, missing: m.common.missing };
  const base = `/${locale}/admin/users`;

  return (
    <>
      <PageHeader title={m.admin.usersTitle} />
      <div className="space-y-6">
        <Card>
          <form action={base} className="mb-4 flex flex-wrap items-center gap-2">
            <input name="q" defaultValue={q ?? ""} placeholder={m.common.search} aria-label={m.common.search} className="h-9 w-56 rounded-md border border-slate-300 px-3 text-sm" />
            <label className="flex items-center gap-1.5 text-sm text-slate-700">
              <input type="checkbox" name="inactive" value="1" defaultChecked={showInactive} className="rounded border-slate-300" />
              {m.admin.showInactive}
            </label>
            <button className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm">{m.common.filter}</button>
          </form>
          <Table>
            <thead>
              <tr>
                <Th>{m.common.name}</Th>
                <Th>{m.admin.role}</Th>
                <Th>{m.common.team}</Th>
                <Th>{m.admin.commissionTier}</Th>
                <Th>{m.admin.brn}</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <Td>
                    <Link href={`${base}/${u.id}`} className="font-medium text-teal-700 hover:underline">{u.fullName}</Link>
                    {!u.isActive ? <span className="ms-2"><Badge tone="red">{m.admin.deactivated}</Badge></span> : null}
                    <div className="text-xs text-slate-500" dir="ltr">{u.email}</div>
                  </Td>
                  <Td>{m.enums.userRole[u.role]}</Td>
                  <Td>{u.teamName ?? "—"}</Td>
                  <Td>{u.tierName ?? "—"}</Td>
                  <Td>
                    {u.brn ? (
                      <span className="flex items-center gap-2"><span dir="ltr">{u.brn}</span><ExpiryBadge expiry={u.brnExpiry} today={today} labels={expiryLabels} /></span>
                    ) : "—"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card title={m.admin.newUser}>
          <ActionForm action={createUserAction} submitLabel={m.common.create}>
            <input type="hidden" name="locale" value={locale} />
            <UserFields m={m} teams={teams} tiers={tiers} />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
