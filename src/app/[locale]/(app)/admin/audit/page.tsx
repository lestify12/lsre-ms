import { Pager } from "@/components/pager";
import { Card, Empty, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import type { AuditAction } from "@/lib/db-types";
import { formatDateTime } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { auditEntityTypes, listAuditLog, listUsers } from "@/lib/services/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: AuditAction[] = ["insert", "update", "delete", "view_sensitive", "export", "login"];

function summarize(values: unknown): string {
  if (values === null || values === undefined) return "";
  const text = typeof values === "string" ? values : JSON.stringify(values);
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

export default async function AuditPage({ searchParams }: PageProps<"/[locale]/admin/audit">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("viewAuditLog");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const entityType = searchParam(sp, "entityType");
  const rawEntity = searchParam(sp, "entityId");
  const entityId = rawEntity && UUID.test(rawEntity) ? rawEntity : undefined;
  const rawUser = searchParam(sp, "userId");
  const userId = rawUser && UUID.test(rawUser) ? rawUser : undefined;
  const rawAction = searchParam(sp, "action") as AuditAction | undefined;
  const action = rawAction && ACTIONS.includes(rawAction) ? rawAction : undefined;
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const [{ rows, hasMore }, types, users] = await Promise.all([
    listAuditLog({ entityType, entityId, userId, action, page }),
    auditEntityTypes(),
    listUsers({ showInactive: true }),
  ]);
  const base = `/${locale}/admin/audit`;
  const href = (p: number) =>
    `${base}?${new URLSearchParams(Object.entries({ entityType, entityId, userId, action, page: String(p) }).filter(([, v]) => v) as [string, string][])}`;
  const select = "h-9 rounded-md border border-slate-300 px-2 text-sm";

  return (
    <>
      <PageHeader title={m.admin.auditTitle} />
      <Card>
        <form action={base} className="mb-4 flex flex-wrap gap-2">
          <select name="entityType" defaultValue={entityType ?? ""} aria-label={m.admin.entity} className={select}>
            <option value="">{m.common.all}</option>
            {types.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select name="action" defaultValue={action ?? ""} aria-label={m.admin.action} className={select}>
            <option value="">{m.common.all}</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>{m.enums.auditAction[a]}</option>
            ))}
          </select>
          <select name="userId" defaultValue={userId ?? ""} aria-label={m.admin.user} className={select}>
            <option value="">{m.common.all}</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName}</option>
            ))}
          </select>
          <input name="entityId" defaultValue={entityId ?? ""} placeholder="ID" dir="ltr" aria-label="ID" className="h-9 w-72 rounded-md border border-slate-300 px-3 font-mono text-xs" />
          <button className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm">{m.common.filter}</button>
        </form>
        {rows.length === 0 ? (
          <Empty>{m.common.noResults}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{m.admin.when}</Th>
                <Th>{m.admin.user}</Th>
                <Th>{m.admin.action}</Th>
                <Th>{m.admin.entity}</Th>
                <Th>{m.admin.changes}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <Td className="whitespace-nowrap">{formatDateTime(r.createdAt, locale)}</Td>
                  <Td>{r.userName ?? m.common.system}</Td>
                  <Td>{m.enums.auditAction[r.action]}</Td>
                  <Td>
                    <div>{r.entityType}</div>
                    {r.entityId ? <a href={`${base}?entityId=${r.entityId}`} className="font-mono text-xs text-teal-700" dir="ltr">{r.entityId.slice(0, 8)}</a> : null}
                  </Td>
                  <Td className="max-w-xl">
                    <div className="break-all font-mono text-xs text-slate-600" dir="ltr">
                      {r.oldValues ? <div className="text-red-700">− {summarize(r.oldValues)}</div> : null}
                      {r.newValues ? <div className="text-green-700">+ {summarize(r.newValues)}</div> : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pager page={page} hasMore={hasMore} href={href} labels={m.common} />
      </Card>
    </>
  );
}
