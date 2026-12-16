import Link from "next/link";
import { assignLeadAction } from "@/actions/leads";
import { ActionForm, SelectField } from "@/components/form";
import { Badge, Card, Empty, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { listUsers } from "@/lib/services/admin";
import { directorQueue } from "@/lib/services/social-funnel";

/** The Sales Director's list: new social media leads waiting to be handed to an agent. */
export default async function ToAssignPage() {
  const { locale, m } = await getI18n();
  const s = m.social;
  const user = await requirePermission("assignLeads");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const queue = await directorQueue(user).catch(() => null);
  if (!queue) return <NoAccess message={s.queueNotDirector} />;
  const users = await listUsers();
  const agents = users
    .filter((u) => u.isActive && (u.role === "agent" || u.role === "sales_manager"))
    .map((u) => ({ value: u.id, label: u.teamName ? `${u.fullName} · ${u.teamName}` : u.fullName }));

  return (
    <>
      <PageHeader title={s.queueTitle} subtitle={s.queueHelp} />
      <Card>
        {queue.length === 0 ? (
          <Empty>{s.queueEmpty}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{s.client}</Th>
                <Th>{s.source}</Th>
                <Th>{s.enquiry}</Th>
                <Th>{s.received}</Th>
                <Th>{s.agent}</Th>
              </tr>
            </thead>
            <tbody>
              {queue.map((l) => (
                <tr key={l.id}>
                  <Td className="font-medium text-zinc-900">
                    <Link href={`/${locale}/leads/${l.id}`} className="hover:underline">
                      {l.fullName}
                    </Link>
                    {l.primaryPhone ? (
                      <div dir="ltr" className="text-xs font-normal text-zinc-500">
                        {l.primaryPhone}
                      </div>
                    ) : null}
                  </Td>
                  <Td>
                    <Badge tone="blue">{m.enums.leadSource[l.source]}</Badge>
                    <div className="mt-1 text-xs text-zinc-500">{m.enums.leadType[l.leadType]}</div>
                  </Td>
                  <Td className="max-w-md">
                    <p className="line-clamp-3 whitespace-pre-line text-sm text-zinc-700">{l.lastPreview ?? l.enquiry ?? "—"}</p>
                    {l.chatId ? (
                      <Link href={`/${locale}/whatsapp?c=${l.chatId}`} className="text-xs font-medium text-brand-700 hover:underline">
                        {s.openChat}
                      </Link>
                    ) : null}
                  </Td>
                  <Td>{formatDateTime(l.createdAt, locale)}</Td>
                  <Td>
                    <ActionForm action={assignLeadAction} inline submitLabel={s.assign} submitVariant="primary">
                      <input type="hidden" name="leadId" value={l.id} />
                      <SelectField name="assignTo" label={s.agent} placeholder={s.chooseAgent} options={agents} fieldClassName="min-w-48 [&_label]:sr-only" />
                    </ActionForm>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
