import "server-only";
import { sql } from "kysely";
import type {
  ContactKind,
  IdDocType,
  LeadSource,
} from "../db-types";
import { audit, getDb, withActor, type Trx } from "../db";
import { can, canSeeOwnedRecord, decidesDirectly, recordScope, type AccessMode, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { requestApproval } from "./approvals";
import { storeDocument } from "./documents";

const PAGE_SIZE = 50;

/** Base query limited to the contacts `user` may see. */
export function visibleContacts(user: CurrentUser, mode: AccessMode = "read") {
  const scope = recordScope(user, mode);
  const db = getDb();
  return db
    .selectFrom("contacts")
    .$if(scope === "own" || (scope === "team" && !user.teamId), (qb) => qb.where("contacts.ownerUserId", "=", user.id))
    .$if(scope === "team" && Boolean(user.teamId), (qb) =>
      qb.where((eb) =>
        eb.or([
          eb("contacts.ownerUserId", "=", user.id),
          eb("contacts.ownerUserId", "in", db.selectFrom("users").select("id").where("teamId", "=", user.teamId!)),
        ]),
      ),
    );
}

export async function canAccessContact(user: CurrentUser, contactId: string, mode: AccessMode = "read"): Promise<boolean> {
  const row = await getDb()
    .selectFrom("contacts")
    .leftJoin("users", "users.id", "contacts.ownerUserId")
    .select(["contacts.ownerUserId", "users.teamId"])
    .where("contacts.id", "=", contactId)
    .executeTakeFirst();
  return !!row && canSeeOwnedRecord(user, row.ownerUserId, row.teamId, mode);
}

export async function searchContacts(user: CurrentUser, q: string, limit = 10) {
  const term = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const digits = q.replace(/\D/g, "");
  return visibleContacts(user)
    .select(["contacts.id", "contacts.fullName", "contacts.primaryPhone", "contacts.email"])
    .where((eb) =>
      eb.or([
        eb("contacts.fullName", "ilike", term),
        eb("contacts.fullNameAr", "ilike", term),
        eb("contacts.email", "ilike", term),
        ...(digits.length >= 4
          ? [eb(sql`regexp_replace(coalesce(contacts.primary_phone, ''), '\\D', '', 'g')`, "like", `%${digits}%`)]
          : []),
      ]),
    )
    .orderBy("contacts.fullName")
    .limit(limit)
    .execute();
}

export async function listContacts(
  user: CurrentUser,
  filters: { q?: string; kind?: ContactKind; page?: number },
) {
  const page = Math.max(1, filters.page ?? 1);
  let q = visibleContacts(user)
    .leftJoin("users as owner", "owner.id", "contacts.ownerUserId")
    .select([
      "contacts.id",
      "contacts.kind",
      "contacts.fullName",
      "contacts.fullNameAr",
      "contacts.primaryPhone",
      "contacts.email",
      "contacts.nationality",
      "contacts.createdAt",
      "owner.fullName as ownerName",
    ]);
  if (filters.kind) q = q.where("contacts.kind", "=", filters.kind);
  if (filters.q) {
    const term = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    q = q.where((eb) =>
      eb.or([
        eb("contacts.fullName", "ilike", term),
        eb("contacts.fullNameAr", "ilike", term),
        eb("contacts.email", "ilike", term),
        eb("contacts.primaryPhone", "ilike", term),
      ]),
    );
  }
  const rows = await q
    .orderBy("contacts.createdAt", "desc")
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE)
    .execute();
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE, page, pageSize: PAGE_SIZE };
}

export async function getContact(user: CurrentUser, id: string) {
  const contact = await getDb()
    .selectFrom("contacts")
    .leftJoin("users as owner", "owner.id", "contacts.ownerUserId")
    .selectAll("contacts")
    .select(["owner.fullName as ownerName", "owner.teamId as ownerTeamId"])
    .where("contacts.id", "=", id)
    .executeTakeFirst();
  if (!contact || !canSeeOwnedRecord(user, contact.ownerUserId, contact.ownerTeamId)) return null;
  return contact;
}

export type ContactInput = {
  kind: ContactKind;
  fullName: string;
  fullNameAr?: string;
  nationality?: string;
  dateOfBirth?: string;
  primaryPhone?: string;
  whatsappPhone?: string;
  email?: string;
  preferredLanguage?: string;
  isUaeResident?: boolean;
  trn?: string;
  source?: LeadSource;
  notes?: string;
};

export function normalisePhone(phone?: string) {
  if (!phone) return null;
  return phone.replace(/[^\d+]/g, "");
}

/** Existing contacts (across the whole company) sharing a phone or email. Names only. */
export async function findPossibleDuplicates(input: { primaryPhone?: string; whatsappPhone?: string; email?: string }, excludeId?: string) {
  const phones = [normalisePhone(input.primaryPhone), normalisePhone(input.whatsappPhone)].filter(
    (p): p is string => !!p && p.length >= 7,
  );
  if (phones.length === 0 && !input.email) return [];
  return getDb()
    .selectFrom("contacts")
    .select(["id", "fullName"])
    .where((eb) =>
      eb.or([
        ...(input.email ? [eb("email", "=", input.email.toLowerCase())] : []),
        ...phones.flatMap((p) => [
          eb(sql`regexp_replace(coalesce(primary_phone, ''), '[^0-9+]', '', 'g')`, "=", p),
          eb(sql`regexp_replace(coalesce(whatsapp_phone, ''), '[^0-9+]', '', 'g')`, "=", p),
        ]),
      ]),
    )
    .$if(Boolean(excludeId), (qb) => qb.where("id", "!=", excludeId!))
    .limit(5)
    .execute();
}

export function contactValues(input: ContactInput) {
  return {
    kind: input.kind,
    fullName: input.fullName,
    fullNameAr: input.fullNameAr ?? null,
    nationality: input.nationality ?? null,
    dateOfBirth: input.dateOfBirth ?? null,
    primaryPhone: input.primaryPhone ?? null,
    whatsappPhone: input.whatsappPhone ?? null,
    email: input.email?.toLowerCase() ?? null,
    preferredLanguage: input.preferredLanguage ?? "en",
    isUaeResident: input.isUaeResident ?? null,
    trn: input.trn ?? null,
    source: input.source ?? null,
    notes: input.notes ?? null,
  };
}

/**
 * Creates a contact owned by `user`. Refuses with `possible_duplicate` when another contact
 * has the same phone or email, unless `confirmDuplicate` is set.
 */
export async function createContact(user: CurrentUser, input: ContactInput & { confirmDuplicate?: boolean }) {
  if (!input.confirmDuplicate) {
    const dupes = await findPossibleDuplicates(input);
    if (dupes.length > 0) throw new DomainError("possible_duplicate", dupes.map((d) => d.fullName).join(", "));
  }
  return withActor(user, async (trx) => {
    const values = { ...contactValues(input), ownerUserId: user.id, createdBy: user.id };
    const row = await trx.insertInto("contacts").values(values).returning("id").executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "contact", row.id, { new: values });
    return row.id;
  });
}

export async function updateContact(user: CurrentUser, id: string, input: ContactInput) {
  const existing = await getContact(user, id);
  if (!existing) throw new DomainError("not_found");
  if (!canSeeOwnedRecord(user, existing.ownerUserId, existing.ownerTeamId, "write")) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    const values = { ...contactValues(input), updatedAt: new Date() };
    await trx.updateTable("contacts").set(values).where("id", "=", id).execute();
    await audit(trx, user, "update", "contact", id, { old: contactValues(existing as ContactInput), new: values });
  });
}

/** Gives a client to another agent. Moving a client to another team needs management approval unless management does it. */
export async function reassignContact(user: CurrentUser, id: string, ownerUserId: string): Promise<"applied" | "pending_approval"> {
  if (!can(user, "assignLeads")) throw new DomainError("forbidden");
  const existing = await getContact(user, id);
  if (!existing) throw new DomainError("not_found");
  if (!canSeeOwnedRecord(user, existing.ownerUserId, existing.ownerTeamId, "write")) throw new DomainError("forbidden");
  const target = await getDb().selectFrom("users").select(["id", "teamId", "fullName", "isActive"]).where("id", "=", ownerUserId).executeTakeFirst();
  if (!target?.isActive) throw new DomainError("invalid_reference");
  return withActor(user, async (trx) => {
    if (target.teamId !== existing.ownerTeamId && !decidesDirectly(user)) {
      await requestApproval(trx, user, {
        kind: "cross_team_reassign",
        entityType: "contact",
        entityId: id,
        payload: { summary: `${existing.fullName} → ${target.fullName}`, link: `/contacts/${id}`, teamId: existing.ownerTeamId, entity: "contact", toUserId: target.id },
      });
      return "pending_approval";
    }
    await reassignContactNow(trx, user, id, ownerUserId);
    return "applied";
  });
}

export async function reassignContactNow(trx: Trx, user: CurrentUser, id: string, ownerUserId: string) {
  const existing = await trx.selectFrom("contacts").select("ownerUserId").where("id", "=", id).executeTakeFirstOrThrow();
  await trx.updateTable("contacts").set({ ownerUserId, updatedAt: new Date() }).where("id", "=", id).execute();
  await audit(trx, user, "update", "contact", id, { old: { ownerUserId: existing.ownerUserId }, new: { ownerUserId } });
}

// ---------------------------------------------------------------------------
// Identity documents
// ---------------------------------------------------------------------------

export async function listIdentityDocuments(contactId: string) {
  return getDb()
    .selectFrom("contactIdentityDocuments")
    .select(["id", "docType", "docNumber", "issuingCountry", "issueDate", "expiryDate", "documentId"])
    .where("contactId", "=", contactId)
    .orderBy("expiryDate", "desc")
    .execute();
}

export async function addIdentityDocument(
  user: CurrentUser,
  contactId: string,
  input: {
    docType: IdDocType;
    docNumber: string;
    issuingCountry?: string;
    issueDate?: string;
    expiryDate?: string;
    file?: File;
  },
) {
  if (!(await canAccessContact(user, contactId, "write"))) throw new DomainError("forbidden");
  return withActor(user, async (trx) => {
    let documentId: string | null = null;
    if (input.file) {
      documentId = await storeDocument(trx, user, {
        ownerType: "contact",
        ownerId: contactId,
        docType:
          input.docType === "emirates_id"
            ? "emirates_id"
            : input.docType === "passport"
              ? "passport"
              : input.docType === "residence_visa"
                ? "visa"
                : input.docType === "trade_licence"
                  ? "trade_licence"
                  : "other",
        file: input.file,
        isSensitive: true,
        expiryDate: input.expiryDate ?? null,
      });
    }
    const row = await trx
      .insertInto("contactIdentityDocuments")
      .values({
        contactId,
        docType: input.docType,
        docNumber: input.docNumber.toUpperCase(),
        issuingCountry: input.issuingCountry ?? null,
        issueDate: input.issueDate ?? null,
        expiryDate: input.expiryDate ?? null,
        documentId,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "contact_identity_document", row.id, {
      new: { contactId, docType: input.docType },
    });
    return row.id;
  });
}

// ---------------------------------------------------------------------------
// Beneficial owners (company contacts)
// ---------------------------------------------------------------------------

export async function listBeneficialOwners(companyContactId: string) {
  return getDb()
    .selectFrom("companyBeneficialOwners")
    .innerJoin("contacts", "contacts.id", "companyBeneficialOwners.ownerContactId")
    .select([
      "companyBeneficialOwners.id",
      "companyBeneficialOwners.ownershipPct",
      "companyBeneficialOwners.isSignatory",
      "contacts.id as contactId",
      "contacts.fullName",
    ])
    .where("companyBeneficialOwners.companyContactId", "=", companyContactId)
    .orderBy("companyBeneficialOwners.ownershipPct", "desc")
    .execute();
}

export async function addBeneficialOwner(
  user: CurrentUser,
  companyContactId: string,
  input: { ownerContactId: string; ownershipPct: number; isSignatory: boolean },
) {
  if (!(await canAccessContact(user, companyContactId, "write"))) throw new DomainError("forbidden");
  await withActor(user, async (trx) => {
    const row = await trx
      .insertInto("companyBeneficialOwners")
      .values({ companyContactId, ...input })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "company_beneficial_owner", row.id, { new: { companyContactId, ...input } });
  });
}
