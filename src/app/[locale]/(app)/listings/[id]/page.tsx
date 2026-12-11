import Link from "next/link";
import { notFound } from "next/navigation";
import { changeListingStatusAction, updateListingAction } from "@/actions/listings";
import { ActionForm, SelectField } from "@/components/form";
import { ActivityCard } from "@/components/records/activity-card";
import { DocumentsCard } from "@/components/records/documents-card";
import { Alert, Badge, Card, DescriptionList, ExpiryBadge, LinkButton, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { formatAed, formatDateTime, formatDay, formatNumber, todayInDubai } from "@/lib/format";
import { canAccessContact } from "@/lib/services/contacts";
import { getListing, listingPriceHistory, listingSellers } from "@/lib/services/listings";
import { listBuildings, listCommunities } from "@/lib/services/locations";
import { listAssignableUsers } from "@/lib/services/users";
import { listingTone } from "@/lib/tones";
import { ListingFields } from "../listing-fields";

export default async function ListingPage({ params }: PageProps<"/[locale]/listings/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const listing = await getListing(id);
  if (!listing) notFound();
  const canEdit = can(user, "manageAnyListing") || (can(user, "manageListings") && listing.listingAgentId === user.id);
  const [sellers, prices, communities, buildings, agents] = await Promise.all([
    listingSellers(listing.propertyId),
    listingPriceHistory(id),
    canEdit ? listCommunities() : Promise.resolve([]),
    canEdit ? listBuildings() : Promise.resolve([]),
    canEdit && can(user, "manageAnyListing") ? listAssignableUsers(user) : Promise.resolve([]),
  ]);
  const visibleSellers = await Promise.all(sellers.map(async (s) => ({ ...s, visible: await canAccessContact(user, s.id) })));
  const today = todayInDubai();
  const expiryLabels = { expired: m.common.expired, expiresSoon: m.common.expiresSoon, valid: m.common.valid, missing: m.common.missing };
  const title = [listing.buildingName, listing.unitNumber].filter(Boolean).join(" ") || m.enums.propertyType[listing.propertyType];
  const community = locale === "ar" && listing.communityNameAr ? listing.communityNameAr : listing.communityName;
  const pricePerSqft = listing.sizeSqft ? Number(listing.askingPrice) / Number(listing.sizeSqft) : null;
  const complianceProblem =
    !listing.sellerAgreementExpiry || !listing.permitExpiry
      ? m.listings.activateHint
      : listing.sellerAgreementExpiry < today
        ? m.errors.form_a_expired
        : listing.permitExpiry < today
          ? m.errors.permit_expired
          : null;
  const canStartDeal = can(user, "manageDeals") && (listing.status === "active" || listing.status === "under_offer");

  return (
    <>
      <PageHeader
        title={title}
        subtitle={`${listing.reference} · ${community}`}
        badges={
          <>
            <Badge tone={listingTone(listing.status)}>{m.enums.listingStatus[listing.status]}</Badge>
            {listing.isExclusive ? <Badge tone="teal">{m.listings.isExclusive}</Badge> : null}
          </>
        }
        actions={canStartDeal ? <LinkButton href={`/${locale}/deals/new?type=secondary&listingId=${listing.id}`}>{m.listings.startDeal}</LinkButton> : null}
      />
      {complianceProblem && listing.status !== "sold" && listing.status !== "withdrawn" ? (
        <div className="mb-4">
          <Alert tone="amber">{complianceProblem}</Alert>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={m.common.details}>
            <DescriptionList
              items={[
                { label: m.listings.askingPrice, value: formatAed(listing.askingPrice, locale) },
                { label: m.listings.pricePerSqft, value: pricePerSqft ? formatNumber(pricePerSqft, locale, 0) : "—" },
                { label: m.listings.propertyType, value: m.enums.propertyType[listing.propertyType] },
                { label: m.listings.bedrooms, value: listing.bedrooms === null ? "—" : listing.bedrooms === 0 ? m.listings.studio : listing.bedrooms },
                { label: m.listings.sizeSqft, value: listing.sizeSqft ? formatNumber(listing.sizeSqft, locale) : "—" },
                { label: m.listings.occupancy, value: listing.occupancy ? m.enums.occupancy[listing.occupancy] : "—" },
                { label: m.listings.leaseEndDate, value: listing.leaseEndDate ? formatDay(listing.leaseEndDate, locale) : "—" },
                { label: m.listings.listingAgent, value: listing.agentName },
                { label: m.listings.titleDeedNumber, value: <span dir="ltr">{listing.titleDeedNumber ?? "—"}</span> },
                { label: m.listings.dldPropertyNumber, value: <span dir="ltr">{listing.dldPropertyNumber ?? "—"}</span> },
              ]}
            />
          </Card>
          {canEdit ? (
            <ActionForm action={updateListingAction} submitLabel={m.common.save} successMessage={m.common.saved} className="space-y-6">
              <input type="hidden" name="listingId" value={listing.id} />
              <ListingFields
                m={m}
                locale={locale}
                communities={communities}
                buildings={buildings}
                agents={agents}
                canChooseAgent={can(user, "manageAnyListing")}
                currentUserId={user.id}
                l={listing}
              />
            </ActionForm>
          ) : null}
          <ActivityCard target={{ listingId: listing.id }} m={m} locale={locale} canLog={can(user, "manageListings")} />
        </div>
        <div className="space-y-6">
          <Card title={m.listings.compliance}>
            <ul className="space-y-3 text-sm">
              <li className="flex items-center justify-between gap-2">
                <span>
                  {m.listings.formA}
                  <span className="block text-xs text-slate-500">
                    {listing.sellerAgreementExpiry ? `${m.common.expires} ${formatDay(listing.sellerAgreementExpiry, locale)}` : "—"}
                  </span>
                </span>
                <ExpiryBadge expiry={listing.sellerAgreementExpiry} today={today} labels={expiryLabels} />
              </li>
              <li className="flex items-center justify-between gap-2">
                <span>
                  {m.listings.permit} <span dir="ltr">{listing.permitNumber ?? ""}</span>
                  <span className="block text-xs text-slate-500">
                    {listing.permitExpiry ? `${m.common.expires} ${formatDay(listing.permitExpiry, locale)}` : "—"}
                  </span>
                </span>
                <ExpiryBadge expiry={listing.permitExpiry} today={today} labels={expiryLabels} />
              </li>
            </ul>
          </Card>
          {canEdit ? (
            <Card title={m.listings.changeStatus}>
              <ActionForm action={changeListingStatusAction} submitLabel={m.common.save} successMessage={m.common.saved}>
                <input type="hidden" name="listingId" value={listing.id} />
                <SelectField
                  name="status"
                  label={m.common.status}
                  defaultValue={listing.status}
                  options={(["draft", "active", "under_offer", "withdrawn", "sold"] as const).map((s) => ({ value: s, label: m.enums.listingStatus[s] }))}
                />
              </ActionForm>
            </Card>
          ) : null}
          <Card title={m.listings.seller}>
            <ul className="space-y-2 text-sm">
              {visibleSellers.map((s) => (
                <li key={s.id}>
                  {s.visible ? (
                    <Link href={`/${locale}/contacts/${s.id}`} className="font-medium text-teal-700 hover:underline">{s.fullName}</Link>
                  ) : (
                    <span className="text-slate-500">{m.listings.sellerHidden}</span>
                  )}
                  <span className="text-xs text-slate-500"> · {formatNumber(s.sharePct, locale)}%</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title={m.listings.priceHistory}>
            <ul className="space-y-1 text-sm">
              {prices.map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span>{formatAed(p.price, locale)}</span>
                  <span className="text-xs text-slate-500">{formatDateTime(p.changedAt, locale)}{p.changedByName ? ` · ${p.changedByName}` : ""}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title={m.listings.portals}>
            <p className="text-sm text-slate-500">{m.listings.portalsPhase2}</p>
          </Card>
          <DocumentsCard
            ownerType="listing"
            ownerId={listing.id}
            m={m}
            locale={locale}
            canUpload={canEdit}
            types={["form_a", "title_deed", "permit", "floor_plan", "noc", "other"]}
          />
        </div>
      </div>
    </>
  );
}
