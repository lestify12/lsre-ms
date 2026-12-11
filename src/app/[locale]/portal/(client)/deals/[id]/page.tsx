import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, Empty, Table, Td, Th } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requireClient } from "@/lib/auth/client-session";
import { formatAed, formatDateTime, formatDay, formatPct } from "@/lib/format";
import { clientDeal } from "@/lib/services/client-portal";
import type { DocumentType } from "@/lib/services/documents";
import { paymentTone } from "@/lib/tones";
import { PaidBar } from "../../paid-bar";

export default async function PortalDealPage({ params }: PageProps<"/[locale]/portal/deals/[id]">) {
  const { id } = await params;
  const client = await requireClient();
  const { locale, m } = await getI18n();
  const deal = /^[0-9a-f-]{36}$/i.test(id) ? await clientDeal(client, id) : null;
  if (!deal) notFound();
  const totalDue = deal.payments.reduce((s, p) => s + Number(p.amountDue), 0);
  const totalPaid = deal.payments.reduce((s, p) => s + Number(p.amountPaid), 0);

  return (
    <>
      <Link href={`/${locale}/portal`} className="text-sm text-teal-700 hover:underline">
        ← {m.portal.myProperties}
      </Link>
      <div className="mt-2 mb-6 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{deal.subject ?? deal.reference}</h1>
          <p className="text-sm text-slate-600">
            {[deal.developerName, deal.projectName].filter(Boolean).join(" · ") || m.enums.dealType[deal.dealType]} · {deal.reference}
          </p>
        </div>
        <Badge tone="blue">{m.enums.dealStage[deal.stage]}</Badge>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={m.portal.payments}>
            {deal.paidPct !== null ? (
              <div className="mb-4">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-600">{fmt(m.portal.paidOfPrice, { pct: formatPct(deal.paidPct, locale) })}</span>
                  <span className="font-medium tabular-nums">{deal.agreedPrice ? formatAed(deal.agreedPrice, locale) : ""}</span>
                </div>
                <PaidBar pct={deal.paidPct} label={m.portal.paidOfPriceShort} />
              </div>
            ) : null}
            {deal.payments.length === 0 ? (
              <Empty>{m.portal.noPayments}</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{m.portal.payment}</Th>
                    <Th>{m.portal.dueDate}</Th>
                    <Th className="text-end">{m.portal.amount}</Th>
                    <Th className="text-end">{m.portal.paid}</Th>
                    <Th>{m.portal.status}</Th>
                  </tr>
                </thead>
                <tbody>
                  {deal.payments.map((p) => (
                    <tr key={p.id}>
                      <Td>
                        <div>{p.milestone ?? m.enums.paymentKind[p.kind]}</div>
                        {p.payee ? <div className="text-xs text-slate-500">{fmt(m.portal.payTo, { payee: p.payee })}</div> : null}
                      </Td>
                      <Td>{p.dueDate ? formatDay(p.dueDate, locale) : "—"}</Td>
                      <Td className="text-end tabular-nums">{formatAed(p.amountDue, locale)}</Td>
                      <Td className="text-end tabular-nums">{formatAed(p.amountPaid, locale)}</Td>
                      <Td>
                        <Badge tone={paymentTone(p.status)}>{m.enums.paymentStatus[p.status]}</Badge>
                      </Td>
                    </tr>
                  ))}
                  <tr className="font-medium">
                    <Td>{m.portal.total}</Td>
                    <Td />
                    <Td className="text-end tabular-nums">{formatAed(totalDue, locale)}</Td>
                    <Td className="text-end tabular-nums">{formatAed(totalPaid, locale)}</Td>
                    <Td />
                  </tr>
                </tbody>
              </Table>
            )}
            <p className="mt-3 text-xs text-slate-500">{m.portal.paymentsHint}</p>
          </Card>

          <Card title={m.portal.documents}>
            {deal.documents.length === 0 ? (
              <Empty>{m.portal.noDocuments}</Empty>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {deal.documents.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <a href={`/api/portal/documents/${d.id}`} className="font-medium text-teal-700 hover:underline">
                        {m.documents.types[d.docType as DocumentType] ?? d.docType}
                      </a>
                      <div className="truncate text-xs text-slate-500">
                        {d.fileName} · {formatDateTime(d.uploadedAt, locale)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={m.portal.details}>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-slate-500">{m.portal.price}</dt>
                <dd className="font-medium tabular-nums">{deal.agreedPrice ? formatAed(deal.agreedPrice, locale) : "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">{m.portal.yourRole}</dt>
                <dd>{m.enums.dealPartyRole[deal.role]}</dd>
              </div>
              {deal.expectedHandover ? (
                <div>
                  <dt className="text-xs text-slate-500">{m.portal.expectedHandover}</dt>
                  <dd>{formatDay(deal.expectedHandover, locale)}</dd>
                </div>
              ) : null}
            </dl>
          </Card>
          {deal.agent ? (
            <Card title={m.portal.yourAgent}>
              <div className="space-y-1 text-sm">
                <div className="font-medium">{deal.agent.fullName}</div>
                {deal.agent.phone ? (
                  <a href={`tel:${deal.agent.phone.replace(/\s+/g, "")}`} className="block text-teal-700 hover:underline" dir="ltr">
                    {deal.agent.phone}
                  </a>
                ) : null}
                <a href={`mailto:${deal.agent.email}`} className="block text-teal-700 hover:underline">
                  {deal.agent.email}
                </a>
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
