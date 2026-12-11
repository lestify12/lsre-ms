import Link from "next/link";
import { Pager } from "@/components/pager";
import { Badge, Card, Empty, LinkButton, NoAccess, PageHeader, Table, Td, Th, cn } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can, recordScope } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import type { LeadStatus } from "@/lib/db-types";
import { daysBetween, formatAed, formatDay } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listLeads, type LeadView } from "@/lib/services/leads";
import { leadTone } from "@/lib/tones";

export default async function LeadsPage({ searchParams }: PageProps<"/[locale]/leads">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageLeads");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const views: LeadView[] = ["mine", "pool", "all"];
  const requested = searchParam(sp, "view") as LeadView | undefined;
  const view: LeadView = requested && views.includes(requested) ? requested : recordScope(user, "write") === "own" ? "mine" : "all";
  const status = searchParam(sp, "status") as LeadStatus | undefined;
  const q = searchParam(sp, "q");
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const { rows, hasMore } = await listLeads(user, { view, status: status && status in m.enums.leadStatus ? status : undefined, q, page });
  const base = `/${locale}/leads`;
  const href = (params: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ view, status, q, ...params }).filter(([, v]) => v) as [string, string][])}`;
  const now = new Date();
  const viewLabel: Record<LeadView, string> = { mine: m.leads.mine, pool: m.leads.pool, all: m.leads.allLeads };

  return (
    <>
      <PageHeader title={m.leads.title} actions={
          <>
            {can(user, "importLeads") ? <LinkButton href={`${base}/import`} variant="secondary">{m.leadImport.title}</LinkButton> : null}
            {can(user, "manageLeads") ? <LinkButton href={`${base}/new`}>{m.leads.new}</LinkButton> : null}
          </>
        } />
      <Card>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <nav className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
            {views.map((v) => (
              <Link
                key={v}
                href={href({ view: v, page: undefined })}
                className={cn("rounded-md px-3 py-1.5 font-medium", v === view ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900")}
              >
                {viewLabel[v]}
              </Link>
            ))}
          </nav>
          <form action={base} className="flex flex-wrap gap-2">
            <input type="hidden" name="view" value={view} />
            <input name="q" defaultValue={q ?? ""} placeholder={m.common.searchContacts} aria-label={m.common.search} className="h-9 w-56 rounded-md border border-slate-300 px-3 text-sm" />
            <select name="status" defaultValue={status ?? ""} aria-label={m.common.status} className="h-9 rounded-md border border-slate-300 px-2 text-sm">
              <option value="">{m.common.all}</option>
              {Object.entries(m.enums.leadStatus).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm">{m.common.filter}</button>
          </form>
        </div>
        {rows.length === 0 ? (
          <Empty>{m.common.noResults}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{m.leads.contact}</Th>
                <Th>{m.leads.leadType}</Th>
                <Th>{m.leads.budget}</Th>
                <Th>{m.leads.source}</Th>
                <Th>{m.common.status}</Th>
                <Th>{m.leads.assignedTo}</Th>
                <Th>{m.leads.lastActivity}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const last = l.lastActivityAt ?? l.assignedAt ?? l.createdAt;
                const idle = daysBetween(last, now);
                return (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <Td>
                      <Link href={`${base}/${l.id}`} className="font-medium text-teal-700 hover:underline">
                        {locale === "ar" && l.fullNameAr ? l.fullNameAr : l.fullName}
                      </Link>
                      <div className="text-xs text-slate-500" dir="ltr">{l.primaryPhone}</div>
                    </Td>
                    <Td>{m.enums.leadType[l.leadType]}</Td>
                    <Td>{l.budgetMax ? formatAed(l.budgetMax, locale) : "—"}</Td>
                    <Td>{m.enums.leadSource[l.source]}</Td>
                    <Td><Badge tone={leadTone(l.status)}>{m.enums.leadStatus[l.status]}</Badge></Td>
                    <Td>{l.ownerName ?? <span className="text-slate-500">{l.teamName ?? m.common.unassigned}</span>}</Td>
                    <Td>
                      <span className={idle >= 3 && l.status !== "lost" && l.status !== "converted" ? "font-medium text-amber-700" : ""}>
                        {formatDay(last.toISOString(), locale)}
                      </span>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <Pager page={page} hasMore={hasMore} href={(p) => href({ page: String(p) })} labels={m.common} />
      </Card>
    </>
  );
}
