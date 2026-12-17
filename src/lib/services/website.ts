import "server-only";
import { sql } from "kysely";
import type { ListingPurpose, PropertyType } from "../db-types";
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
  purpose: ListingPurpose;
  title: string;
  description: string;
  /** The sale price, or for rent the yearly rent. */
  price: number;
  /** Rent only: how many cheques the landlord accepts. */
  cheques: number | null;
  furnished: boolean | null;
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
  /** Photo addresses: the listing's own (/api/media/…) or, for samples, stock photos of Dubai. */
  photos: string[];
  /** A made-up listing shown while the CRM has none on the website: never a real home. */
  sample?: boolean;
};

/** q: words to find in the community, building or title. Purpose: sale unless set. */
export type ListingFilter = { purpose?: ListingPurpose; type?: PropertyType; beds?: number; community?: string; maxPrice?: number; q?: string };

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
      "l.purpose",
      "l.rentCheques",
      "l.furnished",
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
  else q = q.where("l.purpose", "=", filter.purpose ?? "sale");
  if (filter.type) q = q.where("pr.propertyType", "=", filter.type);
  if (filter.beds !== undefined) q = q.where("pr.bedrooms", filter.beds >= 4 ? ">=" : "=", filter.beds);
  if (filter.community) q = q.where("c.name", "=", filter.community);
  if (filter.maxPrice) q = q.where("l.askingPrice", "<=", String(filter.maxPrice));
  if (filter.q) {
    const like = `%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    q = q.where((eb) => eb.or([eb("c.name", "ilike", like), eb("b.name", "ilike", like), eb("l.titleEn", "ilike", like)]));
  }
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
    purpose: r.purpose,
    title: r.titleEn || `${r.bedrooms ? `${r.bedrooms} bedroom ` : ""}${r.propertyType} in ${r.community}`,
    description: r.descriptionEn ?? "",
    price: Number(r.askingPrice),
    cheques: r.rentCheques,
    furnished: r.furnished,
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
    photos: photos.filter((p) => p.listingId === r.id).map((p) => `/api/media/${p.id}`),
  }));
}

/** Made-up homes so the draft site isn't empty before any listing is marked for the website. */
export const SAMPLE_LISTINGS: SiteListing[] = [
  {
    purpose: "sale",
    cheques: null,
    furnished: null,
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
    photos: ["/site/photos/marina-beach.webp"],
    sample: true,
  },
  {
    purpose: "sale",
    cheques: null,
    furnished: null,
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
    photos: ["/site/photos/burj-khalifa-palms.webp"],
    sample: true,
  },
  {
    purpose: "sale",
    cheques: null,
    furnished: null,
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
    photos: ["/site/photos/burj-khalifa.webp", "/site/photos/burj-khalifa-close.webp", "/site/photos/dubai-skyline.webp"],
    sample: true,
  },
  {
    purpose: "sale",
    cheques: null,
    furnished: null,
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
    photos: ["/site/photos/burj-al-arab.webp"],
    sample: true,
  },
  {
    purpose: "sale",
    cheques: null,
    furnished: null,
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
    photos: ["/site/photos/sheikh-zayed-road.webp"],
    sample: true,
  },
  {
    purpose: "sale",
    cheques: null,
    furnished: null,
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
    photos: ["/site/photos/atlantis-palm.webp", "/site/photos/palm-aerial.webp", "/site/photos/burj-al-arab.webp"],
    sample: true,
  },
  {
    reference: "SAMPLE-R1",
    purpose: "rent",
    title: "One-bedroom with marina views",
    description:
      "A furnished one-bedroom apartment on a high floor with a balcony over the marina. Pool, gym and concierge in the building; a short walk to the tram and the beach.",
    price: 120_000,
    cheques: 4,
    furnished: true,
    propertyType: "apartment",
    bedrooms: 1,
    bathrooms: 2,
    sizeSqft: 850,
    view: "Marina",
    parking: 1,
    community: "Dubai Marina",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photos: ["/site/photos/marina-beach.webp"],
    sample: true,
  },
  {
    reference: "SAMPLE-R2",
    purpose: "rent",
    title: "Two-bedroom facing Burj Khalifa",
    description:
      "A furnished two-bedroom apartment looking onto Burj Khalifa and the fountain. Open kitchen, laundry room, and a covered parking space.",
    price: 210_000,
    cheques: 2,
    furnished: true,
    propertyType: "apartment",
    bedrooms: 2,
    bathrooms: 3,
    sizeSqft: 1_350,
    view: "Burj Khalifa",
    parking: 1,
    community: "Downtown Dubai",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photos: ["/site/photos/burj-khalifa-close.webp", "/site/photos/dubai-skyline.webp"],
    sample: true,
  },
  {
    reference: "SAMPLE-R3",
    purpose: "rent",
    title: "Studio near the metro",
    description:
      "An unfurnished studio with a fitted kitchen and built-in wardrobes, five minutes' walk from the metro.",
    price: 65_000,
    cheques: 12,
    furnished: false,
    propertyType: "apartment",
    bedrooms: 0,
    bathrooms: 1,
    sizeSqft: 450,
    view: "City",
    parking: 1,
    community: "Business Bay",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photos: ["/site/photos/museum-of-the-future.webp"],
    sample: true,
  },
  {
    reference: "SAMPLE-R4",
    purpose: "rent",
    title: "Three-bedroom villa near the beach",
    description:
      "An unfurnished three-bedroom villa with a garden, a maid's room and parking for two cars, a few minutes from Jumeirah beach.",
    price: 280_000,
    cheques: 4,
    furnished: false,
    propertyType: "villa",
    bedrooms: 3,
    bathrooms: 4,
    sizeSqft: 3_200,
    view: "Garden",
    parking: 2,
    community: "Jumeirah",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photos: ["/site/photos/burj-al-arab.webp"],
    sample: true,
  },
  {
    reference: "SAMPLE-R5",
    purpose: "rent",
    title: "Beachfront villa on the Palm",
    description:
      "A furnished four-bedroom villa on a frond of the Palm, with a private beach, a pool and views of the skyline.",
    price: 650_000,
    cheques: 1,
    furnished: true,
    propertyType: "villa",
    bedrooms: 4,
    bathrooms: 5,
    sizeSqft: 5_400,
    view: "Sea and skyline",
    parking: 3,
    community: "Palm Jumeirah",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photos: ["/site/photos/atlantis-palm.webp", "/site/photos/palm-aerial.webp"],
    sample: true,
  },
  {
    reference: "SAMPLE-R6",
    purpose: "rent",
    title: "Two-bedroom by the park",
    description:
      "An unfurnished two-bedroom apartment overlooking the park, with a large balcony and a study.",
    price: 165_000,
    cheques: 4,
    furnished: false,
    propertyType: "apartment",
    bedrooms: 2,
    bathrooms: 2,
    sizeSqft: 1_200,
    view: "Park",
    parking: 1,
    community: "Dubai Hills Estate",
    building: null,
    permitNumber: null,
    agentName: "Luxe Signature Real Estate",
    agentBrn: null,
    photos: ["/site/photos/burj-khalifa-palms.webp"],
    sample: true,
  },
];

function sampleMatches(l: SiteListing, f: ListingFilter): boolean {
  if (l.purpose !== (f.purpose ?? "sale")) return false;
  if (f.type && l.propertyType !== f.type) return false;
  if (f.beds !== undefined && (f.beds >= 4 ? (l.bedrooms ?? 0) < 4 : l.bedrooms !== f.beds)) return false;
  if (f.community && l.community !== f.community) return false;
  if (f.maxPrice && l.price > f.maxPrice) return false;
  if (f.q && ![l.community, l.building ?? "", l.title].some((t) => t.toLowerCase().includes(f.q!.toLowerCase()))) return false;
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

/** The areas that have homes for sale (or for rent) on the website, or the sample areas, for the search form. */
export async function siteCommunities(purpose: ListingPurpose = "sale"): Promise<string[]> {
  const { listings } = await siteListings({ purpose });
  return [...new Set(listings.map((l) => l.community))].sort();
}

/** Homes and off-plan projects per area, busiest first: the home page's area list. */
export async function siteAreaCounts(): Promise<{ name: string; homes: number; projects: number }[]> {
  const [{ listings }, projects] = await Promise.all([siteListings(), siteProjects()]);
  const map = new Map<string, { name: string; homes: number; projects: number }>();
  const at = (name: string) => map.get(name) ?? map.set(name, { name, homes: 0, projects: 0 }).get(name)!;
  for (const l of listings) at(l.community).homes++;
  for (const p of projects) if (p.community) at(p.community).projects++;
  return [...map.values()].sort((a, b) => b.homes + b.projects - (a.homes + a.projects) || a.name.localeCompare(b.name));
}

// ---- Off-plan projects ---------------------------------------------------------------------------------------

export type SiteProject = {
  id: string;
  name: string;
  developer: string;
  community: string | null;
  status: "pre_launch" | "launched" | "under_construction";
  handover: string | null;
  /** e.g. "10 / 50 / 40": on booking / during construction / on handover (and after handover, if any). */
  plan: string | null;
  planSteps: { label: string; percent: number }[];
  fromPrice: number | null;
  unitTypes: { propertyType: PropertyType; bedrooms: number | null; fromPrice: number; sizeFrom: number | null }[];
  reraProjectNumber: string | null;
};

const SHOWN_PROJECTS = ["pre_launch", "launched", "under_construction"] as const;

function planSummary(steps: { percent: number; trigger: string }[]): string | null {
  if (!steps.length) return null;
  const parts = { booking: 0, construction: 0, handover: 0, after: 0 };
  for (const s of steps) {
    if (s.trigger === "on_booking") parts.booking += s.percent;
    else if (s.trigger === "on_handover") parts.handover += s.percent;
    else if (s.trigger === "months_after_handover") parts.after += s.percent;
    else parts.construction += s.percent;
  }
  return [parts.booking, parts.construction, parts.handover, parts.after]
    .filter((v, i) => v > 0 || i < 3)
    .filter((v) => v > 0)
    .map((v) => String(Math.round(v)))
    .join(" / ");
}

/** Off-plan projects in the CRM that are being sold (pre-launch, launched or under construction). */
export async function siteProjects(id?: string): Promise<SiteProject[]> {
  let q = getDb()
    .selectFrom("projects as p")
    .innerJoin("developers as d", "d.id", "p.developerId")
    .leftJoin("communities as c", "c.id", "p.communityId")
    .select(["p.id", "p.name", "p.status", "p.expectedHandover", "p.reraProjectNumber", "d.name as developer", "c.name as community"])
    .where("p.status", "in", [...SHOWN_PROJECTS]);
  if (id) q = q.where("p.id", "=", id);
  const rows = await q.orderBy("p.launchDate", "desc").orderBy("p.name").limit(60).execute();
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [units, steps] = await Promise.all([
    getDb()
      .selectFrom("projectUnits")
      .select(["projectId", "propertyType", "bedrooms", "price", "sizeSqft"])
      .where("projectId", "in", ids)
      .where("status", "=", "available")
      .execute(),
    getDb()
      .selectFrom("paymentPlans as pp")
      .innerJoin("paymentPlanMilestones as m", "m.paymentPlanId", "pp.id")
      .select(["pp.projectId", "pp.id as planId", "m.label", "m.percent", "m.trigger", "m.seq"])
      .where("pp.projectId", "in", ids)
      .where("pp.isActive", "=", true)
      .orderBy("pp.name")
      .orderBy("m.seq")
      .execute(),
  ]);
  return rows.map((r) => {
    const mine = units.filter((u) => u.projectId === r.id);
    const firstPlan = steps.find((s) => s.projectId === r.id)?.planId;
    const plan = steps.filter((s) => s.planId === firstPlan).map((s) => ({ label: s.label, percent: Number(s.percent), trigger: s.trigger }));
    const types = new Map<string, SiteProject["unitTypes"][number]>();
    for (const u of mine) {
      const key = `${u.propertyType}:${u.bedrooms ?? ""}`;
      const price = Number(u.price);
      const size = u.sizeSqft === null ? null : Number(u.sizeSqft);
      const t = types.get(key);
      if (!t) types.set(key, { propertyType: u.propertyType, bedrooms: u.bedrooms, fromPrice: price, sizeFrom: size });
      else {
        t.fromPrice = Math.min(t.fromPrice, price);
        if (size !== null) t.sizeFrom = t.sizeFrom === null ? size : Math.min(t.sizeFrom, size);
      }
    }
    return {
      id: r.id,
      name: r.name,
      developer: r.developer,
      community: r.community,
      status: r.status as SiteProject["status"],
      handover: r.expectedHandover,
      plan: planSummary(plan),
      planSteps: plan.map((p) => ({ label: p.label, percent: p.percent })),
      fromPrice: mine.length ? Math.min(...mine.map((u) => Number(u.price))) : null,
      unitTypes: [...types.values()].sort((a, b) => (a.bedrooms ?? 0) - (b.bedrooms ?? 0)),
      reraProjectNumber: r.reraProjectNumber,
    };
  });
}

export async function siteProject(id: string): Promise<SiteProject | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await siteProjects(id))[0] ?? null;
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
  interest?: "buy" | "rent" | "sell" | "offplan" | "invest";
  listingReference?: string;
};

export type EnquiryResult = { ok: true } | { ok: false; reason: "busy" };

const TYPE_FOR: Record<NonNullable<EnquiryInput["interest"]>, IntakeRow["type"]> = {
  buy: "secondary_buyer",
  rent: "tenant",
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
