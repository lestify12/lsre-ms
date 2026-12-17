import Link from "next/link";
import { notFound } from "next/navigation";
import { addListingPhotosAction, changeListingStatusAction, listingPhotoAction, setPublicationAction, updateListingAction } from "@/actions/listings";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, FileField, SelectField } from "@/components/form";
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
import { listingPhotos, listingPublications, PORTALS } from "@/lib/services/portals";
import { listingTone, publicationTone } from "@/lib/tones";
import { ListingFields } from "../listing-fields";

export default async function ListingPage({ params }: PageProps<"/[locale]/listings/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const listing = await getListing(id);
  if (!listing) notFound();
  const canEdit = can(user, "manageAnyListing") || (can(user, "manageListings") && listing.listingAgentId === user.id);
  const [sellers, prices, communities, buildings, agents, photos, publications] = await Promise.all([
    listingSellers(listing.propertyId),
    listingPriceHistory(id),
    canEdit ? listCommunities() : Promise.resolve([]),
    canEdit ? listBuildings() : Promise.resolve([]),
    canEdit && can(user, "manageAnyListing") ? listAssignableUsers(user) : Promise.resolve([]),
    listingPhotos(id),
    listingPublications(id),
  ]);
  const canPublish = can(user, "publishListings");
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
  const canStartDeal = can(user, "manageDeals") && listing.purpose === "sale" && (listing.status === "active" || listing.status === "under_offer");
  const rent = listing.purpose === "rent";

  return (
    <>
      <PageHeader
        title={title}
        subtitle={`${listing.reference} · ${community}`}
        badges={
          <>
            <Badge tone={listingTone(listing.status)}>{m.enums.listingStatus[listing.status]}</Badge>
            {rent ? <Badge tone="blue">{m.enums.listingPurpose.rent}</Badge> : null}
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
          <Card
            title={m.common.details}
            actions={
              canEdit ? (
                <FormDrawer label={m.common.edit} title={`${m.common.edit} · ${title}`} size="xl">
                  <ActionForm action={updateListingAction} submitLabel={m.common.save} className="space-y-6">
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
                </FormDrawer>
              ) : null
            }
          >
            <DescriptionList
              items={[
                { label: m.listings.listingPurpose, value: m.enums.listingPurpose[listing.purpose] },
                { label: m.listings.askingPrice, value: `${formatAed(listing.askingPrice, locale)}${rent ? ` ${m.listings.yearly}` : ""}` },
                ...(rent ? [{ label: m.listings.rentCheques, value: listing.rentCheques ?? "—" }] : []),
                ...(listing.furnished !== null ? [{ label: m.listings.furnished, value: listing.furnished ? m.common.yes : m.common.no }] : []),
                { label: m.listings.pricePerSqft, value: pricePerSqft ? formatNumber(pricePerSqft, locale, 0) : "—" },
                { label: m.listings.propertyType, value: m.enums.propertyType[listing.propertyType] },
                { label: m.listings.bedrooms, value: listing.bedrooms === null ? "—" : listing.bedrooms === 0 ? m.listings.studio : listing.bedrooms },
                { label: m.listings.bathrooms, value: listing.bathrooms ?? "—" },
                { label: m.listings.sizeSqft, value: listing.sizeSqft ? formatNumber(listing.sizeSqft, locale) : "—" },
                ...(listing.plotSqft ? [{ label: m.listings.plotSqft, value: formatNumber(listing.plotSqft, locale) }] : []),
                { label: m.listings.tenure, value: m.enums.tenure[listing.tenure] },
                { label: m.listings.view, value: listing.view || "—" },
                { label: m.listings.parking, value: listing.parkingSpaces ?? "—" },
                { label: m.listings.occupancy, value: listing.occupancy ? m.enums.occupancy[listing.occupancy] : "—" },
                { label: m.listings.leaseEndDate, value: listing.leaseEndDate ? formatDay(listing.leaseEndDate, locale) : "—" },
                { label: m.listings.listingAgent, value: listing.agentName },
                { label: m.listings.titleDeedNumber, value: <span dir="ltr">{listing.titleDeedNumber ?? "—"}</span> },
                { label: m.listings.dldPropertyNumber, value: <span dir="ltr">{listing.dldPropertyNumber ?? "—"}</span> },
                { label: m.listings.makaniNumber, value: <span dir="ltr">{listing.makaniNumber ?? "—"}</span> },
              ]}
            />
            {listing.titleEn || listing.descriptionEn ? (
              <div className="mt-3 border-t border-zinc-100 pt-3">
                {listing.titleEn ? <div className="text-sm font-medium text-zinc-900">{locale === "ar" && listing.titleAr ? listing.titleAr : listing.titleEn}</div> : null}
                {listing.descriptionEn ? (
                  <p className="mt-1 whitespace-pre-line text-sm text-zinc-700">{locale === "ar" && listing.descriptionAr ? listing.descriptionAr : listing.descriptionEn}</p>
                ) : null}
              </div>
            ) : null}
          </Card>
          <ActivityCard target={{ listingId: listing.id }} m={m} locale={locale} canLog={can(user, "manageListings")} />
        </div>
        <div className="space-y-6">
          <Card title={m.listings.compliance}>
            <ul className="space-y-3 text-sm">
              <li className="flex items-center justify-between gap-2">
                <span>
                  {m.listings.formA}
                  <span className="block text-xs text-zinc-500">
                    {listing.sellerAgreementExpiry ? `${m.common.expires} ${formatDay(listing.sellerAgreementExpiry, locale)}` : "—"}
                  </span>
                </span>
                <ExpiryBadge expiry={listing.sellerAgreementExpiry} today={today} labels={expiryLabels} />
              </li>
              <li className="flex items-center justify-between gap-2">
                <span>
                  {m.listings.permit} <span dir="ltr">{listing.permitNumber ?? ""}</span>
                  <span className="block text-xs text-zinc-500">
                    {listing.permitExpiry ? `${m.common.expires} ${formatDay(listing.permitExpiry, locale)}` : "—"}
                  </span>
                </span>
                <ExpiryBadge expiry={listing.permitExpiry} today={today} labels={expiryLabels} />
              </li>
            </ul>
          </Card>
          {canEdit ? (
            <Card
              title={m.common.status}
              actions={
                <FormDrawer label={m.listings.changeStatus} size="md">
                  <ActionForm action={changeListingStatusAction} submitLabel={m.common.save}>
                    <input type="hidden" name="listingId" value={listing.id} />
                    <SelectField
                      name="status"
                      label={m.common.status}
                      defaultValue={listing.status}
                      options={(["draft", "active", "under_offer", "withdrawn", "sold"] as const).map((s) => ({ value: s, label: m.enums.listingStatus[s] }))}
                    />
                  </ActionForm>
                </FormDrawer>
              }
            >
              <Badge tone={listingTone(listing.status)}>{m.enums.listingStatus[listing.status]}</Badge>
            </Card>
          ) : null}
          <Card title={m.listings.seller}>
            <ul className="space-y-2 text-sm">
              {visibleSellers.map((s) => (
                <li key={s.id}>
                  {s.visible ? (
                    <Link href={`/${locale}/contacts/${s.id}`} className="font-medium text-brand-700 hover:underline">{s.fullName}</Link>
                  ) : (
                    <span className="text-zinc-500">{m.listings.sellerHidden}</span>
                  )}
                  <span className="text-xs text-zinc-500"> · {formatNumber(s.sharePct, locale)}%</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title={m.listings.priceHistory}>
            <ul className="space-y-1 text-sm">
              {prices.map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span>{formatAed(p.price, locale)}</span>
                  <span className="text-xs text-zinc-500">{formatDateTime(p.changedAt, locale)}{p.changedByName ? ` · ${p.changedByName}` : ""}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title={m.listings.portals}>
            <ul className="divide-y divide-zinc-100 text-sm">
              {PORTALS.map((portal) => {
                const pub = publications.find((p) => p.portal === portal);
                const live = pub?.status === "pending" || pub?.status === "published";
                return (
                  <li key={portal} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <div className="font-medium text-zinc-900">{m.enums.portal[portal]}</div>
                      <div className="text-xs text-zinc-500">
                        {pub ? (
                          <>
                            <Badge tone={publicationTone(pub.status)}>{m.enums.publicationStatus[pub.status]}</Badge>
                            {pub.lastSyncedAt ? ` ${m.listings.lastPulled} ${formatDateTime(pub.lastSyncedAt, locale)}` : ""}
                            {pub.lastError ? ` · ${pub.lastError}` : ""}
                          </>
                        ) : (
                          m.listings.notPublished
                        )}
                      </div>
                    </div>
                    {canPublish ? (
                      <ActionForm action={setPublicationAction} inline submitLabel={live ? m.listings.unpublish : m.listings.publish} submitVariant={live ? "ghost" : "secondary"}>
                        <input type="hidden" name="listingId" value={listing.id} />
                        <input type="hidden" name="portal" value={portal} />
                        <input type="hidden" name="publish" value={live ? "false" : "true"} />
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-zinc-500">{m.listings.portalsHint}</p>
          </Card>
          <Card
            title={`${m.listings.photos} (${photos.length})`}
            actions={
              canEdit ? (
                <FormDrawer label={m.listings.addPhotos} size="md">
                  <ActionForm action={addListingPhotosAction} submitLabel={m.common.upload}>
                    <input type="hidden" name="listingId" value={listing.id} />
                    <FileField name="photos" label={m.listings.addPhotos} accept="image/jpeg,image/png,image/webp" multiple />
                  </ActionForm>
                </FormDrawer>
              ) : null
            }
          >
            {photos.length === 0 ? (
              <p className="text-sm text-zinc-500">{m.listings.noPhotos}</p>
            ) : (
              <ul className="grid grid-cols-3 gap-2">
                {photos.map((p, i) => (
                  <li key={p.id} className="space-y-1">
                    {/* eslint-disable-next-line @next/next/no-img-element -- served from our own route, sizes vary */}
                    <img src={`/api/media/${p.id}`} alt={`${m.listings.photo} ${i + 1}`} className="aspect-square w-full rounded-md border border-zinc-200 object-cover" />
                    {canEdit ? (
                      <div className="flex flex-wrap gap-1 text-xs">
                        {i > 0 ? (
                          <ActionForm action={listingPhotoAction} inline submitLabel={m.listings.makeCover} submitVariant="ghost">
                            <input type="hidden" name="photoId" value={p.id} />
                            <input type="hidden" name="op" value="cover" />
                          </ActionForm>
                        ) : (
                          <span className="px-1 py-1 text-zinc-500">{m.listings.cover}</span>
                        )}
                        <ActionForm action={listingPhotoAction} inline submitLabel={m.common.remove} submitVariant="ghost" confirm={m.listings.removePhotoConfirm}>
                          <input type="hidden" name="photoId" value={p.id} />
                          <input type="hidden" name="op" value="remove" />
                        </ActionForm>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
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
