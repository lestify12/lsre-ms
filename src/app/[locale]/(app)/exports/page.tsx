import { requestExportAction } from "@/actions/approvals";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { Badge, Card, Empty, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { EXPORT_VALID_DAYS, listMyExports } from "@/lib/services/exports";
import { approvalTone } from "@/lib/tones";

export default async function ExportsPage({ searchParams }: PageProps<"/[locale]/exports">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "requestExport")) return <NoAccess message={m.exports.agentsCannotExport} />;
  const sp = await searchParams;
  const exports = await listMyExports(user);

  return (
    <>
      <PageHeader title={m.exports.title} subtitle={fmt(m.exports.subtitle, { days: EXPORT_VALID_DAYS })} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title={m.exports.mine}>
            {exports.length === 0 ? (
              <Empty>{m.common.noResults}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{m.exports.what}</Th>
                    <Th>{m.common.status}</Th>
                    <Th>{m.exports.requested}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {exports.map((e) => (
                    <tr key={e.id}>
                      <Td>
                        {e.summary}
                        {e.decisionNote ? <div className="text-xs text-slate-500">{e.decisionNote}</div> : null}
                      </Td>
                      <Td>
                        <Badge tone={approvalTone(e.status)}>{m.enums.approvalStatus[e.status]}</Badge>
                        {e.approverName ? <div className="text-xs text-slate-500">{e.approverName}</div> : null}
                      </Td>
                      <Td>{formatDateTime(e.requestedAt, locale)}</Td>
                      <Td>
                        {e.downloadable ? (
                          <a href={`/api/exports/${e.id}`} className="font-medium text-teal-700 hover:underline">{m.exports.downloadOnce}</a>
                        ) : e.downloadedAt ? (
                          <span className="text-xs text-slate-500">{m.exports.downloaded} {formatDateTime(e.downloadedAt, locale)}</span>
                        ) : e.status === "approved" ? (
                          <span className="text-xs text-slate-500">{m.exports.expired}</span>
                        ) : null}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
        <Card title={m.exports.request}>
          <ActionForm action={requestExportAction} submitLabel={m.exports.requestSubmit} resetOnSuccess>
            <TextField name="q" label={m.exports.search} defaultValue={searchParam(sp, "q") ?? ""} />
            <SelectField
              name="kind"
              label={m.contacts.kind}
              defaultValue={searchParam(sp, "kind") ?? ""}
              placeholder={m.common.all}
              options={Object.entries(m.enums.contactKind).map(([value, label]) => ({ value, label }))}
            />
            <TextField name="note" label={m.exports.reason} required />
            <p className="text-xs text-slate-500">{m.exports.hint}</p>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
