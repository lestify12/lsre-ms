import "server-only";
import { sql } from "kysely";
import type { Portal } from "../db-types";
import { audit, getDb, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { todayInDubai } from "../format";
import { putObject } from "../storage";
import { assertPublishable, loadEditable } from "./listings";

/**
 * Portal publishing (SPEC 3.3). Each portal pulls an XML feed from us. A listing is in a portal's feed only while
 * it is active with a valid Form A and permit and someone has published it to that portal, so expiry or a sale
 * takes it off every portal at the next pull. The portal's pull marks pending publications as published.
 */

export const PORTALS = ["property_finder", "bayut", "dubizzle", "website"] as const satisfies readonly Portal[];

export async function listingPublications(listingId: string) {
  return getDb()
    .selectFrom("listingPublications")
    .leftJoin("users", "users.id", "listingPublications.requestedBy")
    .select([
      "listingPublications.portal",
      "listingPublications.status",
      "listingPublications.lastSyncedAt",
      "listingPublications.lastError",
      "listingPublications.requestedAt",
      "users.fullName as requestedByName",
    ])
    .where("listingPublications.listingId", "=", listingId)
    .execute();
}

export async function setPublication(user: CurrentUser, listingId: string, portal: Portal, publish: boolean) {
  if (!can(user, "publishListings")) throw new DomainError("forbidden");
  const listing = await getDb().selectFrom("listings").selectAll().where("id", "=", listingId).executeTakeFirst();
  if (!listing) throw new DomainError("not_found");
  if (publish) {
    if (listing.status !== "active") throw new DomainError("listing_not_active");
    assertPublishable(listing);
    if ((await listingPhotos(listingId)).length === 0) throw new DomainError("listing_needs_photos");
  }
  await withActor(user, async (trx) => {
    await trx
      .insertInto("listingPublications")
      .values({ listingId, portal, status: publish ? "pending" : "unpublished", requestedBy: user.id, requestedAt: sql`now()` })
      .onConflict((oc) =>
        oc.columns(["listingId", "portal"]).doUpdateSet({
          status: publish ? "pending" : "unpublished",
          requestedBy: user.id,
          requestedAt: sql`now()`,
          lastError: null,
        }),
      )
      .execute();
    await audit(trx, user, "update", "listing_publication", listingId, { new: { portal, publish } });
  });
}

/**
 * Daily job, and after a listing changes status: publications of listings that can no longer be advertised are
 * marked unpublished with the reason. (The feed already leaves them out.)
 */
export async function unpublishInvalid(): Promise<number> {
  const today = todayInDubai();
  const reason = sql<string>`case
    when l.status <> 'active' then 'listing ' || l.status
    when l.permit_expiry < ${today}::date then 'permit expired'
    else 'Form A expired' end`;
  const result = await sql<{ n: number }>`
    update listing_publications p set status = 'unpublished', last_error = ${reason}
    from listings l
    where l.id = p.listing_id and p.status in ('pending', 'published')
      and (l.status <> 'active' or l.permit_expiry < ${today}::date or l.seller_agreement_expiry < ${today}::date)`.execute(getDb());
  return Number(result.numAffectedRows ?? 0);
}

// ---------------------------------------------------------------------------
// Photos (served publicly so portals can fetch them; ids are unguessable)
// ---------------------------------------------------------------------------

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_PHOTOS = 40;

export async function listingPhotos(listingId: string) {
  return getDb()
    .selectFrom("listingMedia")
    .select(["id", "kind", "sortOrder", "mimeType"])
    .where("listingId", "=", listingId)
    .orderBy("sortOrder")
    .orderBy("createdAt")
    .execute();
}

export async function addListingPhotos(user: CurrentUser, listingId: string, files: File[]) {
  await loadEditable(user, listingId);
  const photos = files.filter((f) => f.size > 0);
  if (photos.length === 0) throw new DomainError("file_required");
  for (const f of photos) {
    if (!PHOTO_TYPES.includes(f.type)) throw new DomainError("invalid_input", "photo type");
    if (f.size > MAX_PHOTO_BYTES) throw new DomainError("file_too_large");
  }
  const existing = await listingPhotos(listingId);
  if (existing.length + photos.length > MAX_PHOTOS) throw new DomainError("invalid_input", `max ${MAX_PHOTOS} photos`);
  let order = existing.reduce((max, p) => Math.max(max, p.sortOrder), 0);
  const keys: { key: string; type: string }[] = [];
  for (const f of photos) keys.push({ key: await putObject(Buffer.from(await f.arrayBuffer()), { encrypt: false, contentType: f.type }), type: f.type });
  await withActor(user, async (trx) => {
    await trx
      .insertInto("listingMedia")
      .values(keys.map((k) => ({ listingId, storageKey: k.key, mimeType: k.type, kind: "photo", sortOrder: ++order })))
      .execute();
    await audit(trx, user, "insert", "listing_media", listingId, { new: { count: keys.length } });
  });
}

export async function removeListingPhoto(user: CurrentUser, photoId: string) {
  const photo = await getDb().selectFrom("listingMedia").select(["id", "listingId"]).where("id", "=", photoId).executeTakeFirst();
  if (!photo) throw new DomainError("not_found");
  await loadEditable(user, photo.listingId);
  await withActor(user, async (trx) => {
    await trx.deleteFrom("listingMedia").where("id", "=", photoId).execute();
    await audit(trx, user, "delete", "listing_media", photo.listingId, { old: { photoId } });
  });
}

/** Moves a photo to the front, so it becomes the cover photo on portals. */
export async function makeCoverPhoto(user: CurrentUser, photoId: string) {
  const photo = await getDb().selectFrom("listingMedia").select(["id", "listingId"]).where("id", "=", photoId).executeTakeFirst();
  if (!photo) throw new DomainError("not_found");
  await loadEditable(user, photo.listingId);
  await getDb()
    .updateTable("listingMedia")
    .set({ sortOrder: sql`(select coalesce(min(sort_order), 0) - 1 from listing_media where listing_id = ${photo.listingId})` })
    .where("id", "=", photoId)
    .execute();
}

/** A photo for the public media route. Only photos of listings that are active can be fetched. */
export async function readListingPhoto(photoId: string) {
  const photo = await getDb()
    .selectFrom("listingMedia")
    .innerJoin("listings", "listings.id", "listingMedia.listingId")
    .select(["listingMedia.storageKey", "listingMedia.mimeType", "listings.status"])
    .where("listingMedia.id", "=", photoId)
    .executeTakeFirst();
  if (!photo || photo.status !== "active") return null;
  return { storageKey: photo.storageKey, mimeType: photo.mimeType };
}

/** A photo for signed-in users (any listing status). */
export async function readListingPhotoInternal(photoId: string) {
  const photo = await getDb().selectFrom("listingMedia").select(["storageKey", "mimeType"]).where("id", "=", photoId).executeTakeFirst();
  if (!photo) return null;
  return { storageKey: photo.storageKey, mimeType: photo.mimeType };
}

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------

export async function feedListings(portal: Portal) {
  const today = todayInDubai();
  const rows = await getDb()
    .selectFrom("listingPublications as p")
    .innerJoin("listings as l", "l.id", "p.listingId")
    .innerJoin("properties as pr", "pr.id", "l.propertyId")
    .innerJoin("communities as c", "c.id", "pr.communityId")
    .leftJoin("buildings as b", "b.id", "pr.buildingId")
    .innerJoin("users as a", "a.id", "l.listingAgentId")
    .select([
      "l.id",
      "l.reference",
      "l.purpose",
      "l.rentCheques",
      "l.furnished",
      "l.askingPrice",
      "l.permitNumber",
      "l.permitExpiry",
      "l.titleEn",
      "l.titleAr",
      "l.descriptionEn",
      "l.descriptionAr",
      "l.updatedAt",
      "pr.propertyType",
      "pr.bedrooms",
      "pr.bathrooms",
      "pr.sizeSqft",
      "pr.view",
      "pr.parkingSpaces",
      "pr.tenure",
      "c.name as community",
      "b.name as building",
      "a.fullName as agentName",
      "a.email as agentEmail",
      "a.phone as agentPhone",
      "a.brn as agentBrn",
    ])
    .where("p.portal", "=", portal)
    .where("p.status", "in", ["pending", "published"])
    .where("l.status", "=", "active")
    .where("l.permitExpiry", ">=", today)
    .where("l.sellerAgreementExpiry", ">=", today)
    .orderBy("l.reference")
    .execute();
  const photos = rows.length
    ? await getDb()
        .selectFrom("listingMedia")
        .select(["id", "listingId"])
        .where("listingId", "in", rows.map((r) => r.id))
        .orderBy("sortOrder")
        .orderBy("createdAt")
        .execute()
    : [];
  return rows.map((r) => ({ ...r, photoIds: photos.filter((p) => p.listingId === r.id).map((p) => p.id) }));
}

/** Called when a portal fetches its feed: what it received is now published. */
export async function markFeedPulled(portal: Portal, listingIds: string[]) {
  if (listingIds.length === 0) return;
  await getDb()
    .updateTable("listingPublications")
    .set({ status: "published", lastSyncedAt: sql`now()`, lastError: null })
    .where("portal", "=", portal)
    .where("listingId", "in", listingIds)
    .where("status", "in", ["pending", "published"])
    .execute();
}

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const tag = (name: string, value: unknown, attrs = "") =>
  value === null || value === undefined || value === "" ? "" : `<${name}${attrs}>${esc(value)}</${name}>`;

/**
 * The feed as XML. One format for every portal for now: the field names follow common UAE portal feeds,
 * but each portal's current specification must be checked with its account manager before go-live.
 */
export function feedXml(portal: Portal, listings: Awaited<ReturnType<typeof feedListings>>, baseUrl: string, generatedAt = new Date()) {
  const items = listings.map((l) =>
    [
      "<property>",
      tag("reference_number", l.reference),
      tag("permit_number", l.permitNumber),
      tag("offering_type", l.purpose),
      tag("property_type", l.propertyType),
      tag("price", l.askingPrice, l.purpose === "rent" ? ' currency="AED" period="yearly"' : ' currency="AED"'),
      l.purpose === "rent" ? tag("cheques", l.rentCheques) : "",
      tag("furnished", l.furnished === null ? null : l.furnished ? "yes" : "no"),
      tag("community", l.community),
      tag("building", l.building),
      tag("bedrooms", l.bedrooms === 0 ? "studio" : l.bedrooms),
      tag("bathrooms", l.bathrooms),
      tag("size", l.sizeSqft, ' unit="sqft"'),
      tag("view", l.view),
      tag("parking", l.parkingSpaces),
      tag("tenure", l.tenure),
      tag("completion_status", "ready"),
      tag("title_en", l.titleEn),
      tag("title_ar", l.titleAr),
      tag("description_en", l.descriptionEn),
      tag("description_ar", l.descriptionAr),
      "<agent>",
      tag("name", l.agentName),
      tag("email", l.agentEmail),
      tag("phone", l.agentPhone),
      tag("brn", l.agentBrn),
      "</agent>",
      "<photos>",
      ...l.photoIds.map((id, i) => tag("url", `${baseUrl}/api/media/${id}`, ` order="${i + 1}"`)),
      "</photos>",
      tag("last_update", l.updatedAt instanceof Date ? l.updatedAt.toISOString() : l.updatedAt),
      "</property>",
    ]
      .filter(Boolean)
      .join(""),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<list portal="${portal}" generated="${generatedAt.toISOString()}" count="${listings.length}">\n${items.join("\n")}\n</list>\n`;
}
