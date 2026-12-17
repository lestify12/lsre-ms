import Link from "next/link";
import { Pager } from "@/components/pager";
import { Badge, Card, Empty, ExpiryBadge, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import type { ListingStatus } from "@/lib/db-types";
import { formatAed, formatNumber, todayInDubai } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { listListings } from "@/lib/services/listings";
import { listCommunities } from "@/lib/services/locations";
import { listingTone } from "@/lib/tones";

export default async function ListingsPage({ searchParams }: PageProps<"/[locale]/listings">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const sp = await searchParams;
  const rawStatus = searchParam(sp, "status");
  const status = rawStatus && rawStatus in m.enums.listingStatus ? (rawStatus as ListingStatus) : undefined;
  const q = searchParam(sp, "q");
  const communityId = searchParam(sp, "community");
  const mine = searchParam(sp, "mine") === "1";
  const page = Number(searchParam(sp, "page") ?? 1) || 1;
  const [{ rows, hasMore }, communities] = await Promise.all([
    listListings({ q, status, communityId, mine: mine ? user.id : undefined, page }),
    listCommunities(),
  ]);
  const base = `/${locale}/listings`;
  const href = (params: Record<string, string | undefined>) =>
    `${base}?${new URLSearchParams(Object.entries({ q, status, community: communityId, mine: mine ? "1" : undefined, ...params }).filter(([, v]) => v) as [string, string][])}`;
  const today = todayInDubai();
  const expiryLabels = { expired: m.common.expired, expiresSoon: m.common.expiresSoon, valid: m.common.valid, missing: m.common.missing };

  return (
    <>
      <PageHeader title={m.listings.title} actions={can(user, "manageListings") ? <LinkButton href={`${base}/new`}>{m.listings.new}</LinkButton> : null} />
      <Card>
        <form action={base} className="mb-4 flex flex-wrap items-center gap-2">
          <input name="q" defaultValue={q ?? ""} placeholder={m.listings.searchPlaceholder} aria-label={m.common.search} className="h-9 w-64 rounded-md border border-zinc-300 px-3 text-sm" />
          <select name="status" defaultValue={status ?? ""} aria-label={m.common.status} className="h-9 rounded-md border border-zinc-300 px-2 text-sm">
            <option value="">{m.common.all}</option>
            {Object.entries(m.enums.listingStatus).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select name="community" defaultValue={communityId ?? ""} aria-label={m.listings.community} className="h-9 rounded-md border border-zinc-300 px-2 text-sm">
            <option value="">{m.listings.allCommunities}</option>
            {communities.map((c) => (
              <option key={c.id} value={c.id}>{locale === "ar" && c.nameAr ? c.nameAr : c.name}</option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-sm text-zinc-700">
            <input type="checkbox" name="mine" value="1" defaultChecked={mine} className="rounded border-zinc-300" />
            {m.listings.myListings}
          </label>
          <button className="h-9 rounded-md border border-zinc-300 bg-white px-3 text-sm">{m.common.filter}</button>
        </form>
        {rows.length === 0 ? (
          <Empty>{m.common.noResults}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{m.common.reference}</Th>
                <Th>{m.listings.property}</Th>
                <Th>{m.listings.askingPrice}</Th>
                <Th>{m.common.status}</Th>
                <Th>{m.listings.formA}</Th>
                <Th>{m.listings.permit}</Th>
                <Th>{m.listings.listingAgent}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id} className="hover:bg-zinc-50">
                  <Td>
                    <Link href={`${base}/${l.id}`} className="font-medium text-brand-700 hover:underline" dir="ltr">{l.reference}</Link>
                  </Td>
                  <Td>
                    <div className="font-medium text-zinc-900">
                      {[l.buildingName, l.unitNumber].filter(Boolean).join(" ") || m.enums.propertyType[l.propertyType]}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {locale === "ar" && l.communityNameAr ? l.communityNameAr : l.communityName} · {m.enums.propertyType[l.propertyType]}
                      {l.bedrooms !== null ? ` · ${l.bedrooms === 0 ? m.listings.studio : `${l.bedrooms} ${m.listings.br}`}` : ""}
                      {l.sizeSqft ? ` · ${formatNumber(l.sizeSqft, locale)} ${m.common.sqft}` : ""}
                    </div>
                  </Td>
                  <Td>
                    {formatAed(l.askingPrice, locale)}
                    {l.purpose === "rent" ? <div className="text-xs text-zinc-500">{m.enums.listingPurpose.rent} {m.listings.yearly}</div> : null}
                  </Td>
                  <Td><Badge tone={listingTone(l.status)}>{m.enums.listingStatus[l.status]}</Badge></Td>
                  <Td><ExpiryBadge expiry={l.sellerAgreementExpiry} today={today} labels={expiryLabels} /></Td>
                  <Td><ExpiryBadge expiry={l.permitExpiry} today={today} labels={expiryLabels} /></Td>
                  <Td>{l.agentName}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pager page={page} hasMore={hasMore} href={(p) => href({ page: String(p) })} labels={m.common} />
      </Card>
    </>
  );
}
