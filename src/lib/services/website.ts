import "server-only";
import { sql } from "kysely";
import type { PropertyType } from "../db-types";
import { getDb } from "../db";
import { todayInDubai } from "../format";
import { flushOutboundAfterResponse } from "../outbound";
import { intakeLead, type IntakeRow } from "./lead-intake";

/**
 * The company website (test.<domain> for now): the listings an agent has marked for the "website" portal in
 * the CRM, the company's details, and enquiries from its forms, which become CRM leads (source "website").
 * Only what a buyer may see is read here: no owners, unit numbers, title deeds or internal notes.
 */

export type SiteListing = {
  reference: string;
  title: string;
  description: string;
  price: number;
  propertyType: PropertyType;
  bedrooms: number | null;
  bathrooms: number | null;
  sizeSqft: number | null;
  view: string | null;
  parking: number | null;
  community: string;
  building: string | null;
  permitNumber: string | null;
  agentName: string;
  agentBrn: string | null;
  photoIds: string[];
  /** A made-up listing shown while the CRM has none on the website: never a real home. */
  sample?: boolean;
};

export type ListingFilter = { type?: PropertyType; beds?: number; community?: string; maxPrice?: number };

async function liveListings(filter: ListingFilter = {}, reference?: string): Promise<SiteListing[]> {
  const today = todayInDubai();
  let q = getDb()
    .selectFrom("listingPublications as p")
    .innerJoin("listings as l", "l.id", "p.listingId")
    .innerJoin("properties as pr", "pr.id", "l.propertyId")
    .innerJoin("communities as c", "c.id", "pr.communityId")
    .leftJoin("buildings as b", "b.id", "pr.buildingId")
    .innerJoin("users as a", "a.id", "l.listingAgentId")
    .select([
      "l.id",
      "l.reference",
      "l.askingPrice",
      "l.permitNumber",
      "l.titleEn",
      "l.descriptionEn",
      "pr.propertyType",
      "pr.bedrooms",
      "pr.bathrooms",
      "pr.sizeSqft",
      "pr.view",
      "pr.parkingSpaces",
      "c.name as community",
      "b.name as building",
      "a.fullName as agentName",
      "a.brn as agentBrn",
    ])
    .where("p.portal", "=", "website")
    .where("p.status", "in", ["pending", "published"])
    .where("l.status", "=", "active")
    // Dubai rules: a listing is advertised only with a valid permit and seller agreement.
    .where("l.permitExpiry", ">=", today)
    .where("l.sellerAgreementExpiry", ">=", today);
  if (reference) q = q.where("l.reference", "=", reference);
  if (filter.type) q = q.where("pr.propertyType", "=", filter.type);
  if (filter.beds !== undefined) q = q.where("pr.bedrooms", filter.beds >= 4 ? ">=" : "=", filter.beds);
  if (filter.community) q = q.where("c.name", "=", filter.community);
  if (filter.maxPrice) q = q.where("l.askingPrice", "<=", String(filter.maxPrice));
  const rows = await q.orderBy("l.updatedAt", "desc").limit(60).execute();
  const photos = rows.length
    ? await getDb()
        .selectFrom("listingMedia")
        .select(["id", "listingId"])
        .where("listingId", "in", rows.map((r) => r.id))
        .orderBy("sortOrder")
        .orderBy("createdAt")
        .execute()
    : [];
  return rows.map((r) => ({
    reference: r.reference,
    title: r.titleEn || `${r.bedrooms ? `${r.bedrooms} bedroom ` : ""}${r.propertyType} in ${r.community}`,
    description: r.descriptionEn ?? "",
    price: Number(r.askingPrice),
    propertyType: r.propertyType,
    bedrooms: r.bedrooms,
    bathrooms: r.bathrooms,
    sizeSqft: r.sizeSqft === null ? null : Number(r.sizeSqft),
    view: r.view,
    parking: r.parkingSpaces,
    community: r.community,
    building: r.building,
    permitNumber: r.permitNumber,
    agentName: r.agentName,
    agentBrn: r.agentBrn,
    photoIds: photos.filter((p) => p.listingId === r.id).map((p) => p.id),
  }));
}

/** Made-up homes so the draft site isn't empty before any listing is marked for the website. */
export const SAMPLE_LISTINGS: SiteListing[] = [
  {
    reference: "SAMPLE-1",
    title: "Full sea view apartment on a high floor",
    description:
      "A bright two-bedroom apartment with floor-to-ceiling windows over the marina and the sea. Open kitchen, a large living room that opens onto the balcony, and a main bedroom with its own bathroom and walk-in wardrobe. Residents have a pool, gym and 24-hour concierge, a short walk from the tram and the beach.",
    price: 3_450_000,
    propertyType: "apartment",
    bedrooms: 2,
    bathrooms: 3,
    sizeSqft: 1_420,
    view: "Sea and marina",
    parking: 1,
    community: "Dubai Marina",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photoIds: [],
    sample: true,
  },
  {
    reference: "SAMPLE-2",
    title: "Corner villa with a private pool",
    description:
      "A five-bedroom villa on a corner plot, with a landscaped garden, a private pool and a maid's room. Double-height entrance, family room, formal dining, and a fitted kitchen. Close to schools, parks and the golf course.",
    price: 12_800_000,
    propertyType: "villa",
    bedrooms: 5,
    bathrooms: 6,
    sizeSqft: 6_100,
    view: "Park and golf course",
    parking: 3,
    community: "Dubai Hills Estate",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photoIds: [],
    sample: true,
  },
  {
    reference: "SAMPLE-3",
    title: "Penthouse with Burj Khalifa views",
    description:
      "A four-bedroom penthouse with a wraparound terrace facing the Burj Khalifa and the Dubai Fountain. Private lift lobby, a chef's kitchen, and a main suite with a dressing room and spa bathroom.",
    price: 18_500_000,
    propertyType: "penthouse",
    bedrooms: 4,
    bathrooms: 5,
    sizeSqft: 5_250,
    view: "Burj Khalifa and fountain",
    parking: 3,
    community: "Downtown Dubai",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photoIds: [],
    sample: true,
  },
  {
    reference: "SAMPLE-4",
    title: "Townhouse close to the beach",
    description:
      "A three-bedroom townhouse with a private garden and a roof terrace, in a quiet gated community a few minutes from the beach. Fitted kitchen, a study, and a covered parking space for two cars.",
    price: 5_900_000,
    propertyType: "townhouse",
    bedrooms: 3,
    bathrooms: 4,
    sizeSqft: 2_650,
    view: "Community garden",
    parking: 2,
    community: "Jumeirah",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photoIds: [],
    sample: true,
  },
  {
    reference: "SAMPLE-5",
    title: "Waterfront apartment on the canal",
    description:
      "A one-bedroom apartment overlooking the Dubai Water Canal, with a balcony, a fitted kitchen and plenty of storage. Walking distance to cafés, the canal promenade and the metro.",
    price: 1_650_000,
    propertyType: "apartment",
    bedrooms: 1,
    bathrooms: 2,
    sizeSqft: 820,
    view: "Canal",
    parking: 1,
    community: "Business Bay",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photoIds: [],
    sample: true,
  },
  {
    reference: "SAMPLE-6",
    title: "Signature villa on the Palm",
    description:
      "A six-bedroom beachfront villa with its own stretch of sand, an infinity pool and views back to the Dubai skyline. Cinema room, gym, staff quarters and a garage for four cars.",
    price: 46_000_000,
    propertyType: "villa",
    bedrooms: 6,
    bathrooms: 8,
    sizeSqft: 11_200,
    view: "Sea and skyline",
    parking: 4,
    community: "Palm Jumeirah",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photoIds: [],
    sample: true,
  },
];

function sampleMatches(l: SiteListing, f: ListingFilter): boolean {
  if (f.type && l.propertyType !== f.type) return false;
  if (f.beds !== undefined && (f.beds >= 4 ? (l.bedrooms ?? 0) < 4 : l.bedrooms !== f.beds)) return false;
  if (f.community && l.community !== f.community) return false;
  if (f.maxPrice && l.price > f.maxPrice) return false;
  return true;
}

/**
 * The homes on the website. `samples` is true when the CRM has none marked for the website yet, in which case
 * made-up homes are shown, each labelled as a sample.
 */
export async function siteListings(filter: ListingFilter = {}): Promise<{ listings: SiteListing[]; samples: boolean }> {
  const anyLive = await getDb()
    .selectFrom("listingPublications")
    .select("listingId")
    .where("portal", "=", "website")
    .where("status", "in", ["pending", "published"])
    .limit(1)
    .executeTakeFirst();
  if (!anyLive) return { listings: SAMPLE_LISTINGS.filter((l) => sampleMatches(l, filter)), samples: true };
  return { listings: await liveListings(filter), samples: false };
}

export async function siteListing(reference: string): Promise<SiteListing | null> {
  if (reference.startsWith("SAMPLE-")) return SAMPLE_LISTINGS.find((l) => l.reference === reference) ?? null;
  if (!/^[A-Za-z0-9-]{1,40}$/.test(reference)) return null;
  return (await liveListings({}, reference))[0] ?? null;
}

/** The areas that have homes on the website (or the sample areas), for the search form. */
export async function siteCommunities(): Promise<string[]> {
  const { listings } = await siteListings();
  return [...new Set(listings.map((l) => l.community))].sort();
}

/** Company details shown in the footer and on the contact page (from the CRM's company settings). */
export async function siteCompany(): Promise<{ legalName: string; orn: string | null; address: string | null; whatsapp: string | null }> {
  const company = await getDb().selectFrom("company").select(["legalName", "orn", "address"]).executeTakeFirst();
  const wa = await getDb().selectFrom("metaSettings").select("waDisplayPhone").executeTakeFirst();
  const orn = company?.orn && !/^0+$/.test(company.orn) ? company.orn : null;
  return { legalName: company?.legalName ?? "Luxe Signature Real Estate", orn, address: company?.address ?? null, whatsapp: wa?.waDisplayPhone ?? null };
}

// ---- Enquiries -----------------------------------------------------------------------------------------------

const PER_IP_PER_HOUR = 5;
const ALL_PER_HOUR = 300;

export type EnquiryInput = {
  name: string;
  phone?: string;
  email?: string;
  message?: string;
  interest?: "buy" | "sell" | "offplan" | "invest";
  listingReference?: string;
};

export type EnquiryResult = { ok: true } | { ok: false; reason: "busy" };

const TYPE_FOR: Record<NonNullable<EnquiryInput["interest"]>, IntakeRow["type"]> = {
  buy: "secondary_buyer",
  sell: "secondary_seller",
  offplan: "offplan_buyer",
  invest: "investor",
};

/** A website enquiry becomes a CRM lead (source "website"); one quoting a listing goes to that listing's agent. */
export async function submitEnquiry(input: EnquiryInput, ip: string): Promise<EnquiryResult> {
  const counts = await getDb()
    .selectFrom("websiteEnquiries")
    .select((eb) => [
      eb.fn.countAll<string>().as("all"),
      eb.fn.count<string>(sql`case when ip = ${ip} then 1 end`).as("mine"),
    ])
    .where("createdAt", ">", sql<Date>`now() - interval '1 hour'`)
    .executeTakeFirstOrThrow();
  if (Number(counts.mine) >= PER_IP_PER_HOUR || Number(counts.all) >= ALL_PER_HOUR) return { ok: false, reason: "busy" };

  const listingReference = input.listingReference && !input.listingReference.startsWith("SAMPLE-") ? input.listingReference : undefined;
  const result = await getDb()
    .transaction()
    .execute(async (trx) => {
      const r = await intakeLead(
        trx,
        null,
        {
          name: input.name,
          phone: input.phone,
          email: input.email,
          source: "website",
          type: input.interest ? TYPE_FOR[input.interest] : undefined,
          listingReference,
          message: [input.message, input.listingReference ? `Website enquiry about ${input.listingReference}` : null].filter(Boolean).join("\n\n") || undefined,
        },
        { teamId: null, mode: "auto" },
      );
      await trx
        .insertInto("websiteEnquiries")
        .values({ ip, leadId: r.status === "created" ? r.leadId : null })
        .execute();
      return r;
    });
  if (result.status === "created") flushOutboundAfterResponse();
  return { ok: true };
}

/** Daily: forget enquiry records older than 30 days (the leads themselves stay in the CRM). */
export async function purgeWebsiteEnquiries(): Promise<number> {
  const res = await getDb()
    .deleteFrom("websiteEnquiries")
    .where("createdAt", "<", sql<Date>`now() - interval '30 days'`)
    .executeTakeFirst();
  return Number(res.numDeletedRows);
}
