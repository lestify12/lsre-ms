import "server-only";
import { sql } from "kysely";
import type { ListingPurpose, ListingStatus, OccupancyStatus, PropertyType, TenureType } from "../db-types";
import { audit, getDb, withActor, type Trx } from "../db";
import { brnExpired, can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { todayInDubai } from "../format";
import { canAccessContact } from "./contacts";

const PAGE_SIZE = 50;

/** Listings are company inventory: everyone can see them; seller details are shown only to those who can see the seller. */
export async function listListings(filters: {
  q?: string;
  status?: ListingStatus;
  statuses?: ListingStatus[];
  purpose?: ListingPurpose;
  communityId?: string;
  mine?: string;
  page?: number;
}) {
  const page = Math.max(1, filters.page ?? 1);
  let q = getDb()
    .selectFrom("listings")
    .innerJoin("properties", "properties.id", "listings.propertyId")
    .innerJoin("communities", "communities.id", "properties.communityId")
    .leftJoin("buildings", "buildings.id", "properties.buildingId")
    .innerJoin("users as agent", "agent.id", "listings.listingAgentId")
    .select([
      "listings.id",
      "listings.reference",
      "listings.status",
      "listings.purpose",
      "listings.askingPrice",
      "listings.isExclusive",
      "listings.permitExpiry",
      "listings.sellerAgreementExpiry",
      "listings.titleEn",
      "listings.titleAr",
      "properties.propertyType",
      "properties.bedrooms",
      "properties.sizeSqft",
      "properties.unitNumber",
      "communities.name as communityName",
      "communities.nameAr as communityNameAr",
      "buildings.name as buildingName",
      "agent.fullName as agentName",
      "listings.createdAt",
      sql<string | null>`(select lm.id from listing_media lm where lm.listing_id = listings.id and lm.kind = 'photo' order by lm.sort_order, lm.id limit 1)`.as("photoId"),
    ]);
  if (filters.status) q = q.where("listings.status", "=", filters.status);
  if (filters.statuses) q = q.where("listings.status", "in", filters.statuses);
  if (filters.purpose) q = q.where("listings.purpose", "=", filters.purpose);
  if (filters.communityId) q = q.where("properties.communityId", "=", filters.communityId);
  if (filters.mine) q = q.where("listings.listingAgentId", "=", filters.mine);
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) =>
      eb.or([
        eb("listings.reference", "ilike", term),
        eb("listings.titleEn", "ilike", term),
        eb("buildings.name", "ilike", term),
        eb("properties.unitNumber", "ilike", term),
        eb("listings.permitNumber", "ilike", term),
      ]),
    );
  }
  const rows = await q
    .orderBy("listings.updatedAt", "desc")
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE)
    .execute();
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE, page };
}

export async function getListing(id: string) {
  return getDb()
    .selectFrom("listings")
    .innerJoin("properties", "properties.id", "listings.propertyId")
    .innerJoin("communities", "communities.id", "properties.communityId")
    .leftJoin("buildings", "buildings.id", "properties.buildingId")
    .innerJoin("users as agent", "agent.id", "listings.listingAgentId")
    .selectAll("listings")
    .select([
      "properties.communityId",
      "properties.buildingId",
      "properties.unitNumber",
      "properties.dldPropertyNumber",
      "properties.titleDeedNumber",
      "properties.makaniNumber",
      "properties.propertyType",
      "properties.bedrooms",
      "properties.bathrooms",
      "properties.sizeSqft",
      "properties.plotSqft",
      "properties.view",
      "properties.parkingSpaces",
      "properties.tenure",
      "properties.occupancy",
      "properties.leaseEndDate",
      "communities.name as communityName",
      "communities.nameAr as communityNameAr",
      "buildings.name as buildingName",
      "agent.fullName as agentName",
    ])
    .where("listings.id", "=", id)
    .executeTakeFirst();
}

export async function listingSellers(propertyId: string) {
  return getDb()
    .selectFrom("propertyOwners")
    .innerJoin("contacts", "contacts.id", "propertyOwners.contactId")
    .select(["contacts.id", "contacts.fullName", "contacts.primaryPhone", "propertyOwners.sharePct", "propertyOwners.hasMortgage", "propertyOwners.mortgageBank"])
    .where("propertyOwners.propertyId", "=", propertyId)
    .execute();
}

export async function listingPriceHistory(listingId: string) {
  return getDb()
    .selectFrom("listingPriceHistory")
    .leftJoin("users", "users.id", "listingPriceHistory.changedBy")
    .select(["listingPriceHistory.id", "listingPriceHistory.price", "listingPriceHistory.changedAt", "users.fullName as changedByName"])
    .where("listingPriceHistory.listingId", "=", listingId)
    .orderBy("listingPriceHistory.changedAt", "desc")
    .execute();
}

export type PropertyInput = {
  communityId: string;
  buildingId?: string;
  newBuildingName?: string;
  unitNumber?: string;
  dldPropertyNumber?: string;
  titleDeedNumber?: string;
  makaniNumber?: string;
  propertyType: PropertyType;
  bedrooms?: number;
  bathrooms?: number;
  sizeSqft?: number;
  plotSqft?: number;
  view?: string;
  parkingSpaces?: number;
  tenure: TenureType;
  occupancy?: OccupancyStatus;
  leaseEndDate?: string;
};

export type ListingInput = {
  /** For sale unless set. For rent, askingPrice is the yearly rent. */
  purpose?: ListingPurpose;
  rentCheques?: number;
  furnished?: boolean;
  askingPrice: number;
  listingAgentId: string;
  isExclusive: boolean;
  sellerAgreementSignedOn?: string;
  sellerAgreementExpiry?: string;
  permitNumber?: string;
  permitExpiry?: string;
  titleEn?: string;
  titleAr?: string;
  descriptionEn?: string;
  descriptionAr?: string;
  /** The map pin, for checking viewings against agents' phone locations. */
  latitude?: number | null;
  longitude?: number | null;
};

/** Returns the building id, creating the building if a new name was typed. A chosen building also fixes the community. */
async function resolveBuilding(trx: Trx, input: PropertyInput): Promise<string | null> {
  if (input.buildingId) {
    const b = await trx.selectFrom("buildings").select("communityId").where("id", "=", input.buildingId).executeTakeFirst();
    if (!b) throw new DomainError("invalid_reference");
    input.communityId = b.communityId;
    return input.buildingId;
  }
  if (!input.newBuildingName) return null;
  const row = await trx
    .insertInto("buildings")
    .values({ communityId: input.communityId, name: input.newBuildingName })
    .onConflict((oc) => oc.columns(["communityId", "name"]).doUpdateSet({ name: input.newBuildingName! }))
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

function propertyValues(input: PropertyInput, buildingId: string | null) {
  return {
    communityId: input.communityId,
    buildingId,
    unitNumber: input.unitNumber ?? null,
    dldPropertyNumber: input.dldPropertyNumber ?? null,
    titleDeedNumber: input.titleDeedNumber ?? null,
    makaniNumber: input.makaniNumber ?? null,
    propertyType: input.propertyType,
    bedrooms: input.bedrooms ?? null,
    bathrooms: input.bathrooms ?? null,
    sizeSqft: input.sizeSqft === undefined ? null : String(input.sizeSqft),
    plotSqft: input.plotSqft === undefined ? null : String(input.plotSqft),
    view: input.view ?? null,
    parkingSpaces: input.parkingSpaces ?? null,
    tenure: input.tenure,
    occupancy: input.occupancy ?? null,
    leaseEndDate: input.leaseEndDate ?? null,
  };
}

function listingValues(input: ListingInput) {
  const purpose = input.purpose ?? "sale";
  return {
    purpose,
    rentCheques: purpose === "rent" ? (input.rentCheques ?? null) : null,
    furnished: input.furnished ?? null,
    askingPrice: String(input.askingPrice),
    listingAgentId: input.listingAgentId,
    isExclusive: input.isExclusive,
    sellerAgreementSignedOn: input.sellerAgreementSignedOn ?? null,
    sellerAgreementExpiry: input.sellerAgreementExpiry ?? null,
    permitNumber: input.permitNumber ?? null,
    permitExpiry: input.permitExpiry ?? null,
    titleEn: input.titleEn ?? null,
    titleAr: input.titleAr ?? null,
    descriptionEn: input.descriptionEn ?? null,
    descriptionAr: input.descriptionAr ?? null,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
  };
}

async function assertAgentCanList(trx: Trx, agentId: string) {
  const agent = await trx.selectFrom("users").select(["brn", "brnExpiry", "isActive"]).where("id", "=", agentId).executeTakeFirst();
  if (!agent?.isActive) throw new DomainError("invalid_reference");
  if (brnExpired(agent, todayInDubai())) throw new DomainError("agent_brn_expired");
}

/** Agents can only list for themselves; coordinators and managers can list for any agent. */
function effectiveAgent(user: CurrentUser, requested: string) {
  return can(user, "manageAnyListing") ? requested : user.id;
}

export async function createListing(
  user: CurrentUser,
  input: { property: PropertyInput; listing: ListingInput; sellerContactId: string },
): Promise<string> {
  if (!can(user, "manageListings")) throw new DomainError("forbidden");
  if (!(await canAccessContact(user, input.sellerContactId, "write"))) throw new DomainError("invalid_reference");
  return withActor(user, (trx) => insertListing(trx, user, input));
}

/** Creates a property, its seller and a draft listing inside the caller's transaction (also used by the data import). */
export async function insertListing(
  trx: Trx,
  user: CurrentUser,
  input: { property: PropertyInput; listing: ListingInput; sellerContactId: string },
): Promise<string> {
  const listingAgentId = effectiveAgent(user, input.listing.listingAgentId);
  await assertAgentCanList(trx, listingAgentId);
  const buildingId = await resolveBuilding(trx, input.property);
  const property = await trx
    .insertInto("properties")
    .values(propertyValues(input.property, buildingId))
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx.insertInto("propertyOwners").values({ propertyId: property.id, contactId: input.sellerContactId }).execute();
  const listing = await trx
    .insertInto("listings")
    .values({
      ...listingValues({ ...input.listing, listingAgentId }),
      reference: sql<string>`'L-' || lpad(nextval('listing_ref_seq')::text, 6, '0')`,
      propertyId: property.id,
      status: "draft",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx.insertInto("listingPriceHistory").values({ listingId: listing.id, price: String(input.listing.askingPrice), changedBy: user.id }).execute();
  await audit(trx, user, "insert", "listing", listing.id, { new: { propertyId: property.id, ...input.listing } });
  return listing.id;
}

export async function loadEditable(user: CurrentUser, listingId: string) {
  const listing = await getDb().selectFrom("listings").selectAll().where("id", "=", listingId).executeTakeFirst();
  if (!listing) throw new DomainError("not_found");
  if (!can(user, "manageAnyListing") && listing.listingAgentId !== user.id) throw new DomainError("forbidden");
  return listing;
}

export async function updateListing(
  user: CurrentUser,
  listingId: string,
  input: { property: PropertyInput; listing: ListingInput },
) {
  const existing = await loadEditable(user, listingId);
  await withActor(user, async (trx) => {
    const listingAgentId = effectiveAgent(user, input.listing.listingAgentId);
    if (listingAgentId !== existing.listingAgentId) await assertAgentCanList(trx, listingAgentId);
    const buildingId = await resolveBuilding(trx, input.property);
    await trx.updateTable("properties").set(propertyValues(input.property, buildingId)).where("id", "=", existing.propertyId).execute();
    const values = { ...listingValues({ ...input.listing, listingAgentId }), updatedAt: new Date() };
    await trx.updateTable("listings").set(values).where("id", "=", listingId).execute();
    if (Number(existing.askingPrice) !== input.listing.askingPrice) {
      await trx.insertInto("listingPriceHistory").values({ listingId, price: String(input.listing.askingPrice), changedBy: user.id }).execute();
    }
    if (existing.status === "active") assertPublishable({ ...existing, ...values });
    await audit(trx, user, "update", "listing", listingId, { old: listingValues(existing as unknown as ListingInput), new: values });
  });
}

/** Active listings need a signed, unexpired Form A and an unexpired DLD advertising permit. */
export function assertPublishable(l: {
  sellerAgreementSignedOn: string | null;
  sellerAgreementExpiry: string | null;
  permitNumber: string | null;
  permitExpiry: string | null;
}) {
  const today = todayInDubai();
  if (!l.sellerAgreementSignedOn || !l.sellerAgreementExpiry || !l.permitNumber || !l.permitExpiry) {
    throw new DomainError("listing_needs_form_a_and_permit");
  }
  if (l.sellerAgreementExpiry < today) throw new DomainError("form_a_expired");
  if (l.permitExpiry < today) throw new DomainError("permit_expired");
}

export async function changeListingStatus(user: CurrentUser, listingId: string, status: ListingStatus) {
  const existing = await loadEditable(user, listingId);
  if (status === "active") assertPublishable(existing);
  await withActor(user, async (trx) => {
    await trx.updateTable("listings").set({ status, updatedAt: new Date() }).where("id", "=", listingId).execute();
    if (status !== "active") {
      // Off every portal straight away (the feed would leave it out at the next pull anyway).
      await trx
        .updateTable("listingPublications")
        .set({ status: "unpublished", lastError: `listing ${status}` })
        .where("listingId", "=", listingId)
        .where("status", "in", ["pending", "published"])
        .execute();
    }
    await audit(trx, user, "update", "listing", listingId, { old: { status: existing.status }, new: { status } });
  });
}

/** Daily job: active listings whose Form A or permit has expired become "expired". */
export async function expireListings(): Promise<number> {
  const today = todayInDubai();
  const result = await getDb()
    .updateTable("listings")
    .set({ status: "expired", updatedAt: new Date() })
    .where("status", "in", ["active", "under_offer"])
    .where((eb) => eb.or([eb("permitExpiry", "<", today), eb("sellerAgreementExpiry", "<", today)]))
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
}

/** Listings that can start a secondary deal. */
export async function listListingsForDeal() {
  return getDb()
    .selectFrom("listings")
    .innerJoin("properties", "properties.id", "listings.propertyId")
    .innerJoin("communities", "communities.id", "properties.communityId")
    .leftJoin("buildings", "buildings.id", "properties.buildingId")
    .select(["listings.id", "listings.reference", "listings.askingPrice", "properties.unitNumber", "buildings.name as buildingName", "communities.name as communityName"])
    .where("listings.status", "in", ["active", "under_offer"])
    // Deals here are sales: rentals aren't sold.
    .where("listings.purpose", "=", "sale")
    .orderBy("listings.reference", "desc")
    .execute();
}

/** Counts of listings by status, for the tabs on the listings page. */
export async function listingStatusCounts() {
  const rows = await getDb().selectFrom("listings").select(["status", sql<number>`count(*)::int`.as("n")]).groupBy("status").execute();
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<ListingStatus, number>>;
}

/** What the listings page shows beside the list: photo, paperwork, portals and interest. */
export async function listingPreview(id: string) {
  const listing = await getListing(id);
  if (!listing) return null;
  const db = getDb();
  const price = Number(listing.askingPrice);
  const [photo, publications, viewings, deals, matching] = await Promise.all([
    db.selectFrom("listingMedia").select("id").where("listingId", "=", id).where("kind", "=", "photo").orderBy("sortOrder").orderBy("id").limit(1).executeTakeFirst(),
    db.selectFrom("listingPublications").select(["portal", "status"]).where("listingId", "=", id).execute(),
    db.selectFrom("activities").select(sql<number>`count(*)::int`.as("n")).where("listingId", "=", id).where("type", "=", "viewing").executeTakeFirstOrThrow(),
    db.selectFrom("deals").select(sql<number>`count(*)::int`.as("n")).where("listingId", "=", id).executeTakeFirstOrThrow(),
    // Open leads that want this area, can afford it (within 10%) and fit its bedrooms.
    db
      .selectFrom("leads")
      .select(sql<number>`count(*)::int`.as("n"))
      .where("status", "in", ["new", "contacted", "qualified", "viewing", "negotiating", "in_pool"])
      .where(sql<boolean>`${listing.communityId}::uuid = any(community_ids)`)
      .where((eb) => eb.or([eb("budgetMax", "is", null), eb("budgetMax", ">=", String(price * 0.9))]))
      .where((eb) => eb.or([eb("budgetMin", "is", null), eb("budgetMin", "<=", String(price * 1.1))]))
      .$if(listing.bedrooms !== null, (qb) =>
        qb
          .where((eb) => eb.or([eb("bedroomsMin", "is", null), eb("bedroomsMin", "<=", listing.bedrooms!)]))
          .where((eb) => eb.or([eb("bedroomsMax", "is", null), eb("bedroomsMax", ">=", listing.bedrooms!)])),
      )
      .executeTakeFirstOrThrow(),
  ]);
  return { listing, photoId: photo?.id ?? null, publications, viewings: viewings.n, deals: deals.n, matching: matching.n };
}
