import Link from "next/link";
import { Pager } from "@/components/pager";
import { Badge, Card, Empty, LinkButton, NoAccess, PageHeader, Table, Td, Th, buttonClass } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { countryName } from "@/lib/countries";
import type { ContactKind } from "@/lib/db-types";
import { formatDay } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listContacts } from "@/lib/services/contacts";
import { kycTone } from "@/lib/tones";

export default async function ContactsPage({ searchParams }: PageProps<"/[locale]/contacts">) {
  const { locale, m } = await getI18n();
  const user = await requirePermission("manageContacts");
  if (!user) return <NoAccess message={m.common.noAccess} />;
  const sp = await searchParams;
  const q = searchParam(sp, "q");
  const kind = searchParam(sp, "kind") as ContactKind | undefined;
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const { rows, hasMore } = await listContacts(user, { q, kind: kind === "individual" || kind === "company" ? kind : undefined, page });
  const base = `/${locale}/contacts`;
  const pageHref = (p: number) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(kind ? { kind } : {}), page: String(p) })}`;

  return (
    <>
      <PageHeader
        title={m.contacts.title}
        actions={
          <>
            {can(user, "requestExport") ? (
              <LinkButton href={`/${locale}/exports?${new URLSearchParams({ ...(q ? { q } : {}), ...(kind ? { kind } : {}) })}`} variant="secondary">
                {m.exports.exportThese}
              </LinkButton>
            ) : null}
            <LinkButton href={`${base}/new`}>{m.contacts.new}</LinkButton>
          </>
        }
      />
      <Card>
        <form className="mb-4 flex flex-wrap items-end gap-3" action={base}>
          <input
            name="q"
            defaultValue={q ?? ""}
            placeholder={m.common.searchContacts}
            aria-label={m.common.search}
            className="h-10 min-w-64 flex-1 rounded-md border border-slate-300 px-3 text-sm"
          />
          <select name="kind" defaultValue={kind ?? ""} aria-label={m.contacts.kind} className="h-10 rounded-md border border-slate-300 px-3 text-sm">
            <option value="">{m.common.all}</option>
            <option value="individual">{m.enums.contactKind.individual}</option>
            <option value="company">{m.enums.contactKind.company}</option>
          </select>
          <button className={buttonClass("secondary")}>{m.common.search}</button>
        </form>
        {rows.length === 0 ? (
          <Empty>{m.common.noResults}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{m.common.name}</Th>
                <Th>{m.common.phone}</Th>
                <Th>{m.common.email}</Th>
                <Th>{m.contacts.nationality}</Th>
                <Th>{m.contacts.kycStatus}</Th>
                <Th>{m.common.owner}</Th>
                <Th>{m.common.createdAt}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <Td>
                    <Link href={`${base}/${c.id}`} className="font-medium text-teal-700 hover:underline">
                      {locale === "ar" && c.fullNameAr ? c.fullNameAr : c.fullName}
                    </Link>
                    {c.kind === "company" ? <span className="ms-2"><Badge>{m.enums.contactKind.company}</Badge></span> : null}
                  </Td>
                  <Td><span dir="ltr">{c.primaryPhone ?? "—"}</span></Td>
                  <Td>{c.email ?? "—"}</Td>
                  <Td>{countryName(c.nationality, locale)}</Td>
                  <Td>
                    <Badge tone={kycTone(c.kycStatus)}>{c.kycStatus ? m.enums.kycStatus[c.kycStatus] : m.contacts.noKyc}</Badge>
                  </Td>
                  <Td>{c.ownerName ?? m.common.unassigned}</Td>
                  <Td>{formatDay(c.createdAt.toISOString(), locale)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pager page={page} hasMore={hasMore} href={pageHref} labels={m.common} />
      </Card>
    </>
  );
}
