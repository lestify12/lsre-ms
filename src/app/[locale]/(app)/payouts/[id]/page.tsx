import Link from "next/link";
import { notFound } from "next/navigation";
import { markBatchPaidAction } from "@/actions/approvals";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, TextField } from "@/components/form";
import { Alert, Badge, Card, DescriptionList, Empty, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAed, formatDateTime, formatPct } from "@/lib/format";
import { getPayoutBatch, totalsByBeneficiary } from "@/lib/services/payouts";
import { payoutBatchTone } from "@/lib/tones";

export default async function PayoutBatchPage({ params }: PageProps<"/[locale]/payouts/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "managePayouts") && !can(user, "approvePayouts")) return <NoAccess message={m.common.noAccess} />;
  const batch = await getPayoutBatch(user, id);
  if (!batch) notFound();
  const totals = totalsByBeneficiary(batch.lines);
  const grand = batch.lines.reduce((s, l) => s + Number(l.amount), 0);

  return (
    <>
      <PageHeader
        title={`${m.payouts.batch} ${batch.periodLabel}`}
        badges={<Badge tone={payoutBatchTone(batch.status)}>{m.payouts.status[batch.status]}</Badge>}
        subtitle={`${batch.createdByName ?? ""} · ${formatDateTime(batch.createdAt, locale)}`}
        actions={
          batch.lines.length > 0 ? (
            <a href={`/api/payouts/${batch.id}`} className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
              {m.payouts.downloadStatement}
            </a>
          ) : null
        }
      />
      {batch.status === "pending_approval" ? (
        <div className="mb-4">
          <Alert tone="amber">
            {m.payouts.waitingApproval} <Link href={`/${locale}/approvals`} className="font-medium underline">{m.approvals.title}</Link>
          </Alert>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={m.payouts.lines}>
            {batch.lines.length === 0 ? (
              <Empty>{m.payouts.rejectedReleased}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{m.payouts.beneficiary}</Th>
                    <Th>{m.deals.title}</Th>
                    <Th className="text-end">%</Th>
                    <Th className="text-end">{m.payouts.amount}</Th>
                    <Th>{m.common.status}</Th>
                  </tr>
                </thead>
                <tbody>
                  {batch.lines.map((l) => (
                    <tr key={l.id}>
                      <Td>{l.beneficiaryName} <span className="text-xs text-zinc-500">({m.enums.splitBeneficiary[l.beneficiary]})</span></Td>
                      <Td><Link href={`/${locale}/deals/${l.dealId}`} className="text-brand-700 hover:underline" dir="ltr">{l.dealReference}</Link></Td>
                      <Td className="text-end">{formatPct(l.sharePct, locale)}</Td>
                      <Td className="text-end">{formatAed(l.amount, locale)}</Td>
                      <Td>{m.enums.payoutStatus[l.payoutStatus]}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title={m.payouts.totals}>
            <ul className="space-y-1 text-sm">
              {totals.map((t) => (
                <li key={t.name} className="flex justify-between gap-2"><span>{t.name}</span><span>{formatAed(t.total, locale)}</span></li>
              ))}
              <li className="flex justify-between gap-2 border-t border-zinc-100 pt-1 font-medium"><span>{m.payouts.total}</span><span>{formatAed(grand, locale)}</span></li>
            </ul>
          </Card>
          <Card
            title={m.common.details}
            actions={
              batch.status === "approved" && can(user, "managePayouts") ? (
                <FormDrawer label={m.payouts.markPaid} variant="primary" title={`${m.payouts.markPaid} · ${batch.periodLabel}`} description={`${m.payouts.total}: ${formatAed(grand, locale)}`} size="md">
                  <ActionForm action={markBatchPaidAction} submitLabel={m.payouts.markPaid} confirm={m.payouts.markPaidConfirm}>
                    <input type="hidden" name="batchId" value={batch.id} />
                    <TextField name="paymentReference" label={m.payouts.paymentReference} />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: m.payouts.approvedBy, value: batch.approverName ? `${batch.approverName} · ${formatDateTime(batch.decidedAt, locale)}` : "—" },
                { label: m.approvals.decisionNote, value: batch.decisionNote },
                { label: m.payouts.paidOn, value: batch.paidAt ? `${formatDateTime(batch.paidAt, locale)} · ${batch.paidByName ?? ""}` : "—" },
                { label: m.payouts.paymentReference, value: batch.paymentReference },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
