import Link from "next/link";
import { createPayoutBatchAction } from "@/actions/approvals";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, FieldGrid, TextField } from "@/components/form";
import { Badge, Card, Empty, NoAccess, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAed, formatDateTime, formatDay, formatPct, todayInDubai } from "@/lib/format";
import { listPayableSplits, listPayoutBatches } from "@/lib/services/payouts";
import { payoutBatchTone } from "@/lib/tones";

export default async function PayoutsPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "managePayouts") && !can(user, "approvePayouts")) return <NoAccess message={m.common.noAccess} />;
  const [payable, batches] = await Promise.all([listPayableSplits(user), listPayoutBatches(user)]);
  const canCreate = can(user, "managePayouts");
  const payableTotal = payable.reduce((s, p) => s + Number(p.amount), 0);

  return (
    <>
      <PageHeader title={m.payouts.title} subtitle={m.payouts.subtitle} />
      <div className="space-y-6">
        <Card
          title={`${m.payouts.payable} · ${formatAed(payableTotal, locale)}`}
          actions={
            canCreate && payable.length > 0 ? (
              <FormDrawer label={m.payouts.createBatch} variant="primary" description={m.payouts.createHint} size="xl">
                <ActionForm action={createPayoutBatchAction} submitLabel={m.payouts.createBatch}>
                  <FieldGrid>
                    <TextField name="periodLabel" label={m.payouts.period} defaultValue={todayInDubai().slice(0, 7)} required />
                    <TextField name="note" label={m.common.notes} />
                  </FieldGrid>
                  <PayableTable rows={payable} locale={locale} m={m} selectable />
                </ActionForm>
              </FormDrawer>
            ) : null
          }
        >
          {payable.length === 0 ? <Empty>{m.payouts.nothingPayable}</Empty> : <PayableTable rows={payable} locale={locale} m={m} />}
        </Card>
        <Card title={m.payouts.batches}>
          {batches.length === 0 ? (
            <Empty>{m.common.noResults}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{m.payouts.period}</Th>
                  <Th>{m.common.status}</Th>
                  <Th>{m.payouts.lines}</Th>
                  <Th className="text-end">{m.payouts.total}</Th>
                  <Th>{m.payouts.createdBy}</Th>
                  <Th>{m.payouts.paidOn}</Th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="hover:bg-zinc-50">
                    <Td><Link href={`/${locale}/payouts/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.periodLabel}</Link></Td>
                    <Td><Badge tone={payoutBatchTone(b.status)}>{m.payouts.status[b.status]}</Badge></Td>
                    <Td>{b.lines}</Td>
                    <Td className="text-end">{formatAed(b.total, locale)}</Td>
                    <Td>{b.createdByName} · {formatDateTime(b.createdAt, locale)}</Td>
                    <Td>{b.paidAt ? formatDateTime(b.paidAt, locale) : "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}

type Messages = Awaited<ReturnType<typeof getI18n>>["m"];

function PayableTable({
  rows,
  locale,
  m,
  selectable = false,
}: {
  rows: Awaited<ReturnType<typeof listPayableSplits>>;
  locale: "en" | "ar";
  m: Messages;
  selectable?: boolean;
}) {
  return (
    <Table>
      <thead>
        <tr>
          {selectable ? <Th /> : null}
          <Th>{m.payouts.beneficiary}</Th>
          <Th>{m.deals.title}</Th>
          <Th>{m.payouts.receivedOn}</Th>
          <Th className="text-end">%</Th>
          <Th className="text-end">{m.payouts.amount}</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id}>
            {selectable ? (
              <Td>
                <input type="checkbox" name="splitIds" value={s.id} defaultChecked aria-label={s.beneficiaryName} className="size-4" />
              </Td>
            ) : null}
            <Td>
              {s.beneficiaryName} <span className="text-xs text-zinc-500">({m.enums.splitBeneficiary[s.beneficiary]})</span>
            </Td>
            <Td><Link href={`/${locale}/deals/${s.dealId}`} className="text-brand-700 hover:underline" dir="ltr">{s.dealReference}</Link></Td>
            <Td>{s.receivedOn ? formatDay(s.receivedOn, locale) : "—"}</Td>
            <Td className="text-end">{formatPct(s.sharePct, locale)}</Td>
            <Td className="text-end">{formatAed(s.amount, locale)}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
