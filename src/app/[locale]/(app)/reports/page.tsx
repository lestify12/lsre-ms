import Link from "next/link";
import type { ReactNode } from "react";
import { Card, Empty, NoAccess, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAed, formatDay, formatNumber, formatPct, todayInDubai } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import {
  agentRanking,
  commissionByAgent,
  commissionByTeam,
  commissionPipeline,
  developerAging,
  highRiskClients,
  leadResponse,
  leadsBySource,
  reportScope,
  revenueByMonth,
} from "@/lib/services/reports";
import { listTeams } from "@/lib/services/users";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function ReportsPage({ searchParams }: PageProps<"/[locale]/reports">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "viewReports")) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const today = todayInDubai();
  const fromParam = searchParam(sp, "from");
  const toParam = searchParam(sp, "to");
  const range = {
    from: fromParam && DATE_RE.test(fromParam) ? fromParam : `${today.slice(0, 4)}-01-01`,
    to: toParam && DATE_RE.test(toParam) ? toParam : today,
  };
  const teams = user.role === "sales_manager" ? [] : await listTeams();
  const teamParam = searchParam(sp, "team");
  const scope = reportScope(user, teams.some((t) => t.id === teamParam) ? teamParam : null);

  const [pipeline, byAgent, byTeam, aging, revenue, sources, response, ranking, highRisk] = await Promise.all([
    commissionPipeline(scope),
    commissionByAgent(scope, range),
    commissionByTeam(scope),
    developerAging(scope, today),
    revenueByMonth(scope, range),
    leadsBySource(scope, range),
    leadResponse(scope, range),
    agentRanking(scope, range),
    can(user, "reviewKyc") || user.role === "management" ? highRiskClients(scope) : Promise.resolve([]),
  ]);
  const aed = (v: string | null | undefined) => formatAed(v ?? 0, locale, 0);
  const byStatus = (s: string) => pipeline.find((p) => p.status === s);
  const outstanding = pipeline.filter((p) => p.status !== "received" && p.status !== "written_off").reduce((s, p) => s + Number(p.outstanding), 0);
  const receivedTotal = revenue.reduce((s, r) => s + Number(r.received), 0);

  return (
    <>
      <PageHeader title={m.reports.title} subtitle={`${formatDay(range.from, locale)} – ${formatDay(range.to, locale)}`} />
      <form className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
        <label className="grid gap-1">
          <span className="text-xs font-medium text-slate-600">{m.reports.from}</span>
          <input type="date" name="from" defaultValue={range.from} className="h-9 rounded-md border border-slate-300 px-2" />
        </label>
        <label className="grid gap-1">
          <span className="text-xs font-medium text-slate-600">{m.reports.to}</span>
          <input type="date" name="to" defaultValue={range.to} className="h-9 rounded-md border border-slate-300 px-2" />
        </label>
        {teams.length > 0 ? (
          <label className="grid gap-1">
            <span className="text-xs font-medium text-slate-600">{m.reports.team}</span>
            <select name="team" defaultValue={scope.teamId ?? ""} className="h-9 rounded-md border border-slate-300 px-2">
              <option value="">{m.common.all}</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
        ) : null}
        <button className="h-9 rounded-md border border-slate-300 bg-white px-3">{m.common.filter}</button>
      </form>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={m.reports.receivedInRange} value={aed(String(receivedTotal))} />
        <Stat label={m.reports.outstanding} value={aed(String(outstanding))} tone={outstanding > 0 ? "amber" : undefined} />
        <Stat label={m.enums.commissionStatus.expected} value={aed(byStatus("expected")?.amount)} />
        <Stat label={m.enums.commissionStatus.eligible} value={aed(byStatus("eligible")?.amount)} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section title={m.reports.pipeline} empty={pipeline.length === 0} m={m}>
          <Table>
            <thead><tr><Th>{m.common.status}</Th><Th className="text-end">{m.reports.count}</Th><Th className="text-end">{m.reports.amount}</Th><Th className="text-end">{m.reports.stillDue}</Th></tr></thead>
            <tbody>
              {(["expected", "eligible", "invoiced", "received", "written_off"] as const).map((s) => {
                const row = byStatus(s);
                return row ? (
                  <tr key={s}><Td>{m.enums.commissionStatus[s]}</Td><Td className="text-end">{row.count}</Td><Td className="text-end">{aed(row.amount)}</Td><Td className="text-end">{s === "received" || s === "written_off" ? "—" : aed(row.outstanding)}</Td></tr>
                ) : null;
              })}
            </tbody>
          </Table>
        </Section>

        <Section title={m.reports.revenueByMonth} empty={revenue.length === 0} m={m}>
          <Table>
            <thead><tr><Th>{m.reports.month}</Th><Th className="text-end">{m.reports.received}</Th></tr></thead>
            <tbody>{revenue.map((r) => <tr key={r.month}><Td><span dir="ltr">{r.month}</span></Td><Td className="text-end">{aed(r.received)}</Td></tr>)}</tbody>
          </Table>
        </Section>

        <Section title={m.reports.byAgent} empty={byAgent.length === 0} m={m}>
          <Table>
            <thead><tr><Th>{m.reports.agent}</Th><Th className="text-end">{m.reports.deals}</Th><Th className="text-end">{m.reports.expected}</Th><Th className="text-end">{m.reports.received}</Th><Th className="text-end">{m.reports.paidOut}</Th></tr></thead>
            <tbody>
              {byAgent.map((r) => (
                <tr key={r.userId}><Td>{r.fullName}<div className="text-xs text-slate-500">{r.teamName}</div></Td><Td className="text-end">{r.deals}</Td><Td className="text-end">{aed(r.expected)}</Td><Td className="text-end">{aed(r.received)}</Td><Td className="text-end">{aed(r.paidOut)}</Td></tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={m.reports.byTeam} empty={byTeam.length === 0} m={m}>
          <Table>
            <thead><tr><Th>{m.reports.team}</Th><Th className="text-end">{m.reports.expected}</Th><Th className="text-end">{m.reports.received}</Th><Th className="text-end">{m.reports.stillDue}</Th></tr></thead>
            <tbody>{byTeam.map((r) => <tr key={r.teamName ?? "-"}><Td>{r.teamName ?? "—"}</Td><Td className="text-end">{aed(r.expected)}</Td><Td className="text-end">{aed(r.received)}</Td><Td className="text-end">{aed(r.outstanding)}</Td></tr>)}</tbody>
          </Table>
        </Section>

        <Section title={m.reports.developerAging} hint={m.reports.developerAgingHint} empty={aging.length === 0} m={m} wide>
          <Table>
            <thead><tr><Th>{m.reports.developer}</Th><Th className="text-end">{m.reports.notYetDue}</Th><Th className="text-end">0–30</Th><Th className="text-end">31–60</Th><Th className="text-end">61–90</Th><Th className="text-end">90+</Th><Th className="text-end">{m.reports.total}</Th></tr></thead>
            <tbody>
              {aging.map((r) => (
                <tr key={r.developerId}>
                  <Td><Link href={`/${locale}/developers/${r.developerId}`} className="text-teal-700 hover:underline">{r.name}</Link></Td>
                  <Td className="text-end">{aed(r.notDue)}</Td><Td className="text-end">{aed(r.d0to30)}</Td><Td className="text-end">{aed(r.d31to60)}</Td><Td className="text-end">{aed(r.d61to90)}</Td>
                  <Td className={Number(r.over90) > 0 ? "text-end font-medium text-red-700" : "text-end"}>{aed(r.over90)}</Td><Td className="text-end font-medium">{aed(r.total)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={m.reports.agentRanking} empty={ranking.length === 0} m={m}>
          <Table>
            <thead><tr><Th>{m.reports.agent}</Th><Th className="text-end">{m.reports.closed}</Th><Th className="text-end">{m.reports.closedValue}</Th><Th className="text-end">{m.reports.open}</Th></tr></thead>
            <tbody>{ranking.map((r) => <tr key={r.fullName}><Td>{r.fullName}<div className="text-xs text-slate-500">{r.teamName}</div></Td><Td className="text-end">{r.closed}</Td><Td className="text-end">{aed(r.value)}</Td><Td className="text-end">{r.open}</Td></tr>)}</tbody>
          </Table>
        </Section>

        <Section title={m.reports.leadsBySource} empty={sources.length === 0} m={m}>
          <Table>
            <thead><tr><Th>{m.leads.source}</Th><Th className="text-end">{m.reports.leads}</Th><Th className="text-end">{m.reports.converted}</Th><Th className="text-end">{m.reports.conversion}</Th><Th className="text-end">{m.reports.lost}</Th></tr></thead>
            <tbody>
              {sources.map((r) => (
                <tr key={r.source}>
                  <Td>{m.enums.leadSource[r.source as keyof typeof m.enums.leadSource] ?? r.source}</Td>
                  <Td className="text-end">{r.total}</Td><Td className="text-end">{r.converted}</Td>
                  <Td className="text-end">{formatPct((Number(r.converted) / Math.max(1, Number(r.total))) * 100, locale)}</Td>
                  <Td className="text-end">{r.lost}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        <Section title={m.reports.leadResponse} hint={m.reports.leadResponseHint} empty={response.length === 0} m={m}>
          <Table>
            <thead><tr><Th>{m.reports.team}</Th><Th className="text-end">{m.reports.assigned}</Th><Th className="text-end">{m.reports.medianHours}</Th><Th className="text-end">{m.reports.noActivity}</Th><Th className="text-end">{m.reports.reclaimed}</Th></tr></thead>
            <tbody>
              {response.map((r) => (
                <tr key={r.teamName ?? "-"}>
                  <Td>{r.teamName ?? "—"}</Td><Td className="text-end">{r.assigned}</Td>
                  <Td className="text-end">{r.medianHours ? formatNumber(r.medianHours, locale, 1) : "—"}</Td>
                  <Td className="text-end">{r.noActivity}</Td><Td className="text-end">{r.reclaimed}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Section>

        {highRisk.length > 0 ? (
          <Section title={m.reports.highRisk} empty={false} m={m}>
            <Table>
              <thead><tr><Th>{m.common.name}</Th><Th>{m.kyc.risk}</Th><Th>{m.common.status}</Th><Th>{m.common.owner}</Th></tr></thead>
              <tbody>
                {highRisk.map((r) => (
                  <tr key={r.id}>
                    <Td><Link href={`/${locale}/contacts/${r.id}`} className="text-teal-700 hover:underline">{r.fullName}</Link></Td>
                    <Td>{r.risk ? m.enums.riskRating[r.risk as keyof typeof m.enums.riskRating] : "—"}{r.isPep ? " · PEP" : ""}</Td>
                    <Td>{m.enums.kycStatus[r.status as keyof typeof m.enums.kycStatus]}</Td>
                    <Td>{r.ownerName ?? "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Section>
        ) : null}
      </div>
    </>
  );
}

type Messages = Awaited<ReturnType<typeof getI18n>>["m"];

function Section({ title, hint, empty, children, m, wide }: { title: string; hint?: string; empty: boolean; children: ReactNode; m: Messages; wide?: boolean }) {
  return (
    <div className={wide ? "xl:col-span-2" : undefined}>
      <Card title={title}>
        {hint ? <p className="mb-3 text-xs text-slate-500">{hint}</p> : null}
        {empty ? <Empty>{m.common.noResults}</Empty> : <div className="overflow-x-auto">{children}</div>}
      </Card>
    </div>
  );
}
