import "server-only";
import type { ContactKind, LeadSource, PropertyType, TenureType } from "../db-types";
import { audit, withActor, getDb } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { csvRecords } from "../csv";
import { DomainError } from "../errors";
import { contactValues, findPossibleDuplicates, normalisePhone, type ContactInput } from "./contacts";
import { insertListing, type ListingInput, type PropertyInput } from "./listings";

/**
 * One-off import of existing records (go-live, SPEC phase 4): contacts first, then listings that point at
 * those contacts as sellers. Every row is checked before anything is written; with `commit` the whole file
 * is written in one transaction, so a file either goes in completely or not at all.
 * Listings always come in as drafts: the agent adds photos and publishes, which runs the permit checks.
 */

export type ImportKind = "contacts" | "listings";
export type RowProblem = { row: number; message: string };
export type ImportReport = {
  kind: ImportKind;
  rows: number;
  ready: number;
  /** Rows left out on purpose (already in the system). */
  skipped: RowProblem[];
  /** Rows that must be fixed before the file can be imported. */
  errors: RowProblem[];
  committed: boolean;
  created: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const yes = (v: string) => /^(y|yes|true|1|نعم)$/i.test(v.trim());
const optional = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

const CONTACT_KINDS: ContactKind[] = ["individual", "company"];
const LEAD_SOURCES: LeadSource[] = [
  "property_finder", "bayut", "dubizzle", "website", "meta_ads", "facebook", "instagram", "google_ads", "whatsapp", "walk_in", "referral", "developer_event", "existing_client", "other",
];
const PROPERTY_TYPES: PropertyType[] = ["apartment", "villa", "townhouse", "penthouse", "duplex", "plot", "office", "retail", "warehouse", "other"];
const TENURES: TenureType[] = ["freehold", "leasehold"];

function numberOrError(v: string | undefined, field: string, problems: string[], opts: { int?: boolean; positive?: boolean } = {}) {
  const raw = optional(v)?.replace(/,/g, "");
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || (opts.int && !Number.isInteger(n)) || (opts.positive && n <= 0)) {
    problems.push(`${field}: "${v}" is not a valid number`);
    return undefined;
  }
  return n;
}

function dateOrError(v: string | undefined, field: string, problems: string[]) {
  const d = optional(v);
  if (d === undefined) return undefined;
  if (!DATE_RE.test(d) || Number.isNaN(Date.parse(d))) {
    problems.push(`${field}: "${v}" must be a date like 2026-03-31`);
    return undefined;
  }
  return d;
}

async function usersByEmail() {
  const users = await getDb().selectFrom("users").select(["id", "email", "isActive", "role"]).execute();
  return new Map(users.map((u) => [u.email.toLowerCase(), u]));
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

type ContactRow = { row: number; input: ContactInput; ownerUserId: string };

async function checkContacts(records: Record<string, string>[], actor: CurrentUser) {
  const users = await usersByEmail();
  const ready: ContactRow[] = [];
  const skipped: RowProblem[] = [];
  const errors: RowProblem[] = [];
  const seen = new Map<string, number>();
  for (const [i, r] of records.entries()) {
    const row = i + 2; // header is row 1
    const problems: string[] = [];
    const fullName = optional(r.full_name);
    if (!fullName) problems.push("full_name is required");
    const kind = (optional(r.kind)?.toLowerCase() ?? "individual") as ContactKind;
    if (!CONTACT_KINDS.includes(kind)) problems.push(`kind: "${r.kind}" must be individual or company`);
    const email = optional(r.email)?.toLowerCase();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problems.push(`email: "${r.email}" is not an email address`);
    const phone = optional(r.phone);
    if (!phone && !email) problems.push("phone or email is required");
    const nationality = optional(r.nationality)?.toUpperCase();
    if (nationality && !/^[A-Z]{2}$/.test(nationality)) problems.push(`nationality: "${r.nationality}" must be a 2-letter country code (AE, GB, IN…)`);
    const source = optional(r.source)?.toLowerCase() as LeadSource | undefined;
    if (source && !LEAD_SOURCES.includes(source)) problems.push(`source: "${r.source}" is not one of ${LEAD_SOURCES.join(", ")}`);
    const language = optional(r.preferred_language)?.toLowerCase();
    if (language && !["en", "ar"].includes(language)) problems.push(`preferred_language: "${r.preferred_language}" must be en or ar`);
    let ownerUserId = actor.id;
    const ownerEmail = optional(r.owner_email)?.toLowerCase();
    if (ownerEmail) {
      const owner = users.get(ownerEmail);
      if (!owner?.isActive) problems.push(`owner_email: no active user ${ownerEmail}`);
      else ownerUserId = owner.id;
    }
    if (problems.length) {
      errors.push({ row, message: problems.join("; ") });
      continue;
    }
    // Duplicates inside the file, then against what is already in the system.
    const keys = [email, normalisePhone(phone)].filter((k): k is string => !!k && k.length >= 5);
    const earlier = keys.map((k) => seen.get(k)).find((n) => n !== undefined);
    if (earlier) {
      skipped.push({ row, message: `same phone or email as row ${earlier}` });
      continue;
    }
    const existing = await findPossibleDuplicates({ primaryPhone: phone, whatsappPhone: optional(r.whatsapp), email });
    if (existing.length) {
      skipped.push({ row, message: `already in the system: ${existing.map((d) => d.fullName).join(", ")}` });
      continue;
    }
    keys.forEach((k) => seen.set(k, row));
    ready.push({
      row,
      ownerUserId,
      input: {
        kind,
        fullName: fullName!,
        fullNameAr: optional(r.full_name_ar),
        nationality,
        primaryPhone: phone,
        whatsappPhone: optional(r.whatsapp),
        email,
        preferredLanguage: language,
        isUaeResident: optional(r.uae_resident) === undefined ? undefined : yes(r.uae_resident),
        trn: optional(r.trn),
        source,
        notes: optional(r.notes),
      },
    });
  }
  return { ready, skipped, errors };
}

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

type ListingRow = { row: number; sellerContactId: string; property: PropertyInput; listing: ListingInput };

async function checkListings(records: Record<string, string>[]) {
  const db = getDb();
  const users = await usersByEmail();
  const communities = await db.selectFrom("communities").select(["id", "name"]).execute();
  const communityByName = new Map(communities.map((c) => [c.name.toLowerCase(), c.id]));
  const ready: ListingRow[] = [];
  const skipped: RowProblem[] = [];
  const errors: RowProblem[] = [];
  for (const [i, r] of records.entries()) {
    const row = i + 2;
    const problems: string[] = [];

    // Seller: an existing contact, found by phone or email (import contacts first).
    let sellerContactId: string | undefined;
    const sellerEmail = optional(r.seller_email)?.toLowerCase();
    const sellerPhone = optional(r.seller_phone);
    if (!sellerEmail && !sellerPhone) problems.push("seller_phone or seller_email is required");
    else {
      const matches = await findPossibleDuplicates({ primaryPhone: sellerPhone, email: sellerEmail });
      if (matches.length === 0) problems.push("seller not found: import the seller as a contact first");
      else if (matches.length > 1) problems.push(`seller matches several contacts (${matches.map((m) => m.fullName).join(", ")}): use the email`);
      else sellerContactId = matches[0].id;
    }

    const communityId = communityByName.get(optional(r.community)?.toLowerCase() ?? "");
    if (!communityId) problems.push(`community: "${r.community ?? ""}" is not in the community list (Admin can add it)`);
    const propertyType = optional(r.property_type)?.toLowerCase() as PropertyType | undefined;
    if (!propertyType || !PROPERTY_TYPES.includes(propertyType)) problems.push(`property_type: must be one of ${PROPERTY_TYPES.join(", ")}`);
    const tenure = (optional(r.tenure)?.toLowerCase() ?? "freehold") as TenureType;
    if (!TENURES.includes(tenure)) problems.push("tenure: must be freehold or leasehold");
    const askingPrice = numberOrError(r.asking_price, "asking_price", problems, { positive: true });
    if (askingPrice === undefined && !problems.some((p) => p.startsWith("asking_price"))) problems.push("asking_price is required");
    const agent = users.get(optional(r.agent_email)?.toLowerCase() ?? "");
    if (!agent?.isActive || agent.role !== "agent") problems.push(`agent_email: "${r.agent_email ?? ""}" is not an active agent`);

    const property: PropertyInput = {
      communityId: communityId ?? "",
      newBuildingName: optional(r.building),
      unitNumber: optional(r.unit_number),
      dldPropertyNumber: optional(r.dld_property_number),
      titleDeedNumber: optional(r.title_deed_number),
      propertyType: propertyType ?? "other",
      bedrooms: numberOrError(r.bedrooms, "bedrooms", problems, { int: true }),
      bathrooms: numberOrError(r.bathrooms, "bathrooms", problems, { int: true }),
      sizeSqft: numberOrError(r.size_sqft, "size_sqft", problems, { positive: true }),
      tenure,
    };
    const listing: ListingInput = {
      askingPrice: askingPrice ?? 0,
      listingAgentId: agent?.id ?? "",
      isExclusive: yes(r.exclusive ?? ""),
      sellerAgreementSignedOn: dateOrError(r.form_a_signed, "form_a_signed", problems),
      sellerAgreementExpiry: dateOrError(r.form_a_expiry, "form_a_expiry", problems),
      permitNumber: optional(r.permit_number),
      permitExpiry: dateOrError(r.permit_expiry, "permit_expiry", problems),
      titleEn: optional(r.title_en),
      titleAr: optional(r.title_ar),
      descriptionEn: optional(r.description_en),
    };
    if (problems.length) {
      errors.push({ row, message: problems.join("; ") });
      continue;
    }
    // The same unit in the same building is already listed: leave it out.
    if (property.unitNumber && property.newBuildingName) {
      const existing = await db
        .selectFrom("properties")
        .innerJoin("buildings", "buildings.id", "properties.buildingId")
        .innerJoin("listings", "listings.propertyId", "properties.id")
        .select("listings.reference")
        .where("buildings.communityId", "=", communityId!)
        .where((eb) => eb(eb.fn("lower", ["buildings.name"]), "=", property.newBuildingName!.toLowerCase()))
        .where("properties.unitNumber", "=", property.unitNumber)
        .where("listings.status", "not in", ["withdrawn", "expired", "sold"])
        .executeTakeFirst();
      if (existing) {
        skipped.push({ row, message: `unit already listed as ${existing.reference}` });
        continue;
      }
    }
    ready.push({ row, sellerContactId: sellerContactId!, property, listing });
  }
  return { ready, skipped, errors };
}

// ---------------------------------------------------------------------------

/** Checks a CSV file and, with `commit`, imports it when every row is valid. */
export async function importCsv(actor: CurrentUser, kind: ImportKind, csvText: string, commit: boolean): Promise<ImportReport> {
  if (!can(actor, "manageUsers")) throw new DomainError("forbidden");
  const records = csvRecords(csvText).filter((r) => Object.values(r).some((v) => v !== ""));
  const report: ImportReport = { kind, rows: records.length, ready: 0, skipped: [], errors: [], committed: false, created: 0 };
  if (kind === "contacts") {
    const { ready, skipped, errors } = await checkContacts(records, actor);
    Object.assign(report, { ready: ready.length, skipped, errors });
    if (!commit || errors.length || ready.length === 0) return report;
    await withActor(actor, async (trx) => {
      for (const r of ready) {
        const values = { ...contactValues(r.input), ownerUserId: r.ownerUserId, createdBy: actor.id };
        const row = await trx.insertInto("contacts").values(values).returning("id").executeTakeFirstOrThrow();
        await audit(trx, actor, "insert", "contact", row.id, { new: { ...values, importedFromRow: r.row } });
      }
    });
    return { ...report, committed: true, created: ready.length };
  }
  const { ready, skipped, errors } = await checkListings(records);
  Object.assign(report, { ready: ready.length, skipped, errors });
  if (!commit || errors.length || ready.length === 0) return report;
  await withActor(actor, async (trx) => {
    for (const r of ready) await insertListing(trx, actor, { property: r.property, listing: r.listing, sellerContactId: r.sellerContactId });
  });
  return { ...report, committed: true, created: ready.length };
}
