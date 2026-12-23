import "server-only";
import type { LeadSource, LeadType } from "../db-types";
import { audit, getDb, type Trx } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { csvRecords } from "../csv";
import { DomainError } from "../errors";
import { findPossibleDuplicates } from "./contacts";
import { nextAgentInTeam, setLeadOwner } from "./leads";

/**
 * Leads from outside the app (SPEC 3.2): CSV import by managers, and an inbound endpoint for portals,
 * the website and ad platforms. Contacts are matched on phone or email; a lead whose source reference
 * was already received is skipped, so a portal can safely send the same lead twice.
 */

export const LEAD_SOURCES = [
  "property_finder", "bayut", "dubizzle", "website", "meta_ads", "facebook", "instagram", "google_ads", "whatsapp",
  "walk_in", "referral", "developer_event", "existing_client", "other",
] as const satisfies readonly LeadSource[];
export const LEAD_TYPES = ["secondary_buyer", "secondary_seller", "offplan_buyer", "investor", "tenant"] as const satisfies readonly LeadType[];

export type IntakeRow = {
  name: string;
  phone?: string;
  email?: string;
  source: LeadSource;
  type?: LeadType;
  reference?: string;
  /** One of our listing references (L-000123): the lead goes straight to that listing's agent. */
  listingReference?: string;
  budgetMax?: number;
  bedrooms?: number;
  message?: string;
};

/** directorId: the lead goes to this person (the Sales Director) to hand to an agent, unless it names one of our listings. */
/** `agentId`: the lead belongs to this agent straight away (a client they phoned or who phoned them). */
export type Routing = { teamId: string | null; mode: "auto" | "pool"; directorId?: string | null; agentId?: string | null };

export type IntakeResult = { status: "created"; leadId: string; contactReused: boolean } | { status: "duplicate" };

export async function intakeLead(trx: Trx, actor: CurrentUser | null, row: IntakeRow, routing: Routing): Promise<IntakeResult> {
  if (row.reference) {
    const existing = await trx
      .selectFrom("leads")
      .select("id")
      .where("source", "=", row.source)
      .where("sourceReference", "=", row.reference)
      .executeTakeFirst();
    if (existing) return { status: "duplicate" };
  }

  const matches = row.phone || row.email ? await findPossibleDuplicates({ primaryPhone: row.phone, email: row.email }) : [];
  let contactId = matches[0]?.id;
  if (!contactId) {
    const contact = await trx
      .insertInto("contacts")
      .values({
        kind: "individual",
        fullName: row.name,
        primaryPhone: row.phone ?? null,
        email: row.email?.toLowerCase() ?? null,
        source: row.source,
        createdBy: actor?.id ?? null,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    contactId = contact.id;
    await audit(trx, actor, "insert", "contact", contactId, { new: { fullName: row.name, source: row.source, via: "lead_intake" } });
  }

  // A lead about one of our listings goes to that listing's agent.
  let ownerId: string | null = null;
  let teamId = routing.teamId;
  if (row.listingReference) {
    const listing = await trx
      .selectFrom("listings")
      .innerJoin("users", "users.id", "listings.listingAgentId")
      .select(["users.id", "users.teamId", "users.isActive"])
      .where("listings.reference", "=", row.listingReference.toUpperCase())
      .executeTakeFirst();
    if (listing?.isActive) {
      ownerId = listing.id;
      teamId = listing.teamId;
    }
  }
  let toAgent = false;
  if (!ownerId && routing.agentId) {
    const agent = await trx.selectFrom("users").select(["id", "teamId"]).where("id", "=", routing.agentId).where("isActive", "=", true).executeTakeFirst();
    if (agent) {
      ownerId = agent.id;
      teamId = agent.teamId ?? teamId;
      toAgent = true;
    }
  }
  let toDirector = false;
  if (!ownerId && routing.directorId) {
    const director = await trx.selectFrom("users").select(["id", "teamId"]).where("id", "=", routing.directorId).where("isActive", "=", true).executeTakeFirst();
    if (director) {
      ownerId = director.id;
      teamId = director.teamId ?? teamId;
      toDirector = true;
    }
  }
  if (!ownerId && routing.mode === "auto" && teamId) ownerId = await nextAgentInTeam(trx, teamId);

  const lead = await trx
    .insertInto("leads")
    .values({
      contactId,
      leadType: row.type ?? "secondary_buyer",
      source: row.source,
      sourceReference: row.reference ?? null,
      status: "in_pool",
      teamId,
      budgetMax: row.budgetMax === undefined ? null : String(row.budgetMax),
      bedroomsMin: row.bedrooms ?? null,
      bedroomsMax: row.bedrooms ?? null,
      enquiry: row.message ? row.message.slice(0, 4000) : null,
      propertyTypes: [],
      communityIds: [],
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await setLeadOwner(trx, actor, lead.id, null, ownerId, toDirector ? "sales_director" : toAgent ? "agent_call" : ownerId ? (row.listingReference ? "listing_agent" : "round_robin") : "pool");
  if (toDirector) await trx.updateTable("leads").set({ awaitingDirector: true }).where("id", "=", lead.id).execute();
  await audit(trx, actor, "insert", "lead", lead.id, { new: { contactId, source: row.source, reference: row.reference, ownerId, via: "lead_intake" } });
  return { status: "created", leadId: lead.id, contactReused: matches.length > 0 };
}

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

export type ImportReport = { created: number; contactsReused: number; duplicates: number; errors: { row: number; message: string }[] };

const num = (v: string | undefined) => {
  if (!v) return undefined;
  const n = Number(v.replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
};

/** Turns one CSV record into an intake row, or an error message. */
export function parseImportRecord(r: Record<string, string>, defaultSource: LeadSource): IntakeRow | string {
  const name = r.name || r.full_name;
  if (!name) return "name is required";
  const phone = r.phone || r.mobile || undefined;
  const email = r.email || undefined;
  if (!phone && !email) return "phone or email is required";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "email is not valid";
  const source = (r.source || defaultSource) as LeadSource;
  if (!LEAD_SOURCES.includes(source as (typeof LEAD_SOURCES)[number])) return `unknown source "${r.source}"`;
  const type = (r.type || undefined) as LeadType | undefined;
  if (type && !LEAD_TYPES.includes(type as (typeof LEAD_TYPES)[number])) return `unknown type "${r.type}"`;
  const budgetMax = num(r.budget || r.budget_max);
  const bedrooms = num(r.bedrooms);
  if (Number.isNaN(budgetMax) || Number.isNaN(bedrooms)) return "budget and bedrooms must be numbers";
  return {
    name: name.slice(0, 200),
    phone,
    email,
    source,
    type,
    reference: r.reference || undefined,
    listingReference: r.listing_reference || r.listing || undefined,
    budgetMax,
    bedrooms: bedrooms === undefined ? undefined : Math.min(20, Math.round(bedrooms)),
    message: r.notes || r.message || undefined,
  };
}

const MAX_IMPORT_ROWS = 2000;

export async function importLeadsCsv(user: CurrentUser, csvText: string, options: { defaultSource: LeadSource; teamId: string | null; mode: "auto" | "pool" }) {
  if (!can(user, "importLeads")) throw new DomainError("forbidden");
  // Sales managers import into their own team only.
  const teamId = user.role === "sales_manager" ? user.teamId : options.teamId;
  const records = csvRecords(csvText);
  if (records.length === 0) throw new DomainError("import_empty");
  if (records.length > MAX_IMPORT_ROWS) throw new DomainError("invalid_input", `max ${MAX_IMPORT_ROWS} rows`);

  const report: ImportReport = { created: 0, contactsReused: 0, duplicates: 0, errors: [] };
  // Each row is its own transaction: one bad row doesn't undo the rest.
  for (const [i, record] of records.entries()) {
    const rowNumber = i + 2; // header is row 1
    const parsed = parseImportRecord(record, options.defaultSource);
    if (typeof parsed === "string") {
      report.errors.push({ row: rowNumber, message: parsed });
      continue;
    }
    try {
      const result = await getDb()
        .transaction()
        .execute((trx) => intakeLead(trx, user, parsed, { teamId, mode: options.mode }));
      if (result.status === "duplicate") report.duplicates++;
      else {
        report.created++;
        if (result.contactReused) report.contactsReused++;
      }
    } catch (err) {
      report.errors.push({ row: rowNumber, message: err instanceof Error ? err.message.slice(0, 200) : "failed" });
    }
  }
  await audit(getDb(), user, "insert", "lead_import", null, { new: { ...report, errors: report.errors.length, teamId, mode: options.mode } });
  return report;
}
