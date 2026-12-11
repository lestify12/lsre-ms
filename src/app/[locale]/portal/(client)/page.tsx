import Link from "next/link";
import { Badge, Card, Empty } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requireClient } from "@/lib/auth/client-session";
import { formatAed, formatDay, formatPct } from "@/lib/format";
import { clientDeals } from "@/lib/services/client-portal";
import { PaidBar } from "./paid-bar";

export default async function PortalHome() {
  const client = await requireClient();
  const { locale, m } = await getI18n();
  const deals = await clientDeals(client);
  return (
    <>
      <h1 className="text-2xl font-semibold text-slate-900">{fmt(m.portal.welcome, { name: client.fullName })}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">{m.portal.homeHint}</p>
      {deals.length === 0 ? (
        <Card>
          <Empty>{m.portal.noDeals}</Empty>
        </Card>
      ) : (
        <div className="space-y-4">
          {deals.map((d) => (
            <Link key={d.id} href={`/${locale}/portal/deals/${d.id}`} className="block rounded-lg border border-slate-200 bg-white p-5 shadow-sm hover:border-teal-300">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-lg font-semibold text-slate-900">{d.subject ?? d.reference}</div>
                  <div className="text-sm text-slate-600">
                    {[d.developerName, d.projectName].filter(Boolean).join(" · ") || m.enums.dealType[d.dealType]} · {d.reference}
                  </div>
                </div>
                <Badge tone="blue">{m.enums.dealStage[d.stage]}</Badge>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                <div>
                  <div className="text-xs text-slate-500">{m.portal.price}</div>
                  <div className="font-medium tabular-nums">{d.agreedPrice ? formatAed(d.agreedPrice, locale) : "—"}</div>
                </div>
                {d.nextDue ? (
                  <div>
                    <div className="text-xs text-slate-500">{m.portal.nextPayment}</div>
                    <div className="font-medium tabular-nums">
                      {formatAed(d.nextDue.amount, locale)} · {d.nextDue.dueDate ? formatDay(d.nextDue.dueDate, locale) : "—"}
                    </div>
                  </div>
                ) : null}
                {d.paidPct !== null ? (
                  <div>
                    <div className="text-xs text-slate-500">{fmt(m.portal.paidOfPrice, { pct: formatPct(d.paidPct, locale) })}</div>
                    <PaidBar pct={d.paidPct} label={m.portal.paidOfPriceShort} />
                  </div>
                ) : null}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
