import "server-only";
import { sql } from "kysely";
import type {
  CddLevel,
  ContactKind,
  IdDocType,
  KycStatus,
  LeadSource,
  RiskRating,
  ScreeningResult,
} from "../db-types";
import { audit, getDb, withActor, type Trx } from "../db";
import { can, canSeeOwnedRecord, decidesDirectly, recordScope, type AccessMode, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { requestApproval, type ApprovalContext } from "./approvals";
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

/** Latest KYC check status per contact, with approved-but-expired shown as expired. */
export function kycStatusSelect() {
  return sql<KycStatus | null>`(
    select case when k.status = 'approved' and k.valid_until < current_date then 'expired' else k.status::text end
      from kyc_checks k where k.contact_id = contacts.id order by k.created_at desc limit 1)`;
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
      kycStatusSelect().as("kycStatus"),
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
    .select(["owner.fullName as ownerName", "owner.teamId as ownerTeamId", kycStatusSelect().as("kycStatus")])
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

// ---------------------------------------------------------------------------
// KYC / AML
// ---------------------------------------------------------------------------

export async function listKycChecks(contactId: string) {
  return getDb()
    .selectFrom("kycChecks")
    .leftJoin("users", "users.id", "kycChecks.reviewedBy")
    .selectAll("kycChecks")
    .select("users.fullName as reviewerName")
    .where("kycChecks.contactId", "=", contactId)
    .orderBy("kycChecks.createdAt", "desc")
    .execute();
}

/** An agent asks compliance to review a client. */
export async function requestKyc(
  user: CurrentUser,
  contactId: string,
  input: { cddLevel: CddLevel; sourceOfFunds?: string; sourceOfWealth?: string; notes?: string },
) {
  if (!can(user, "requestKyc")) throw new DomainError("forbidden");
  if (!(await canAccessContact(user, contactId, "write"))) throw new DomainError("forbidden");
  return withActor(user, async (trx) => {
    const row = await trx
      .insertInto("kycChecks")
      .values({
        contactId,
        status: "pending",
        cddLevel: input.cddLevel,
        sourceOfFunds: input.sourceOfFunds ?? null,
        sourceOfWealth: input.sourceOfWealth ?? null,
        notes: input.notes ?? null,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, user, "insert", "kyc_check", row.id, { new: { contactId, status: "pending" } });
    return row.id;
  });
}

/**
 * Compliance records screening results and approves or rejects. Database rules enforce EDD and sanctions.
 * Approving a high-risk client or a PEP needs senior management sign-off: the review is saved, the check stays
 * pending, and it is approved when management approves the request. Returns whether that happened.
 */
export async function reviewKyc(
  user: CurrentUser,
  kycId: string,
  input: {
    decision: "approved" | "rejected";
    cddLevel: CddLevel;
    risk: RiskRating;
    isPep: boolean;
    sanctionsResult: ScreeningResult;
    screeningProvider?: string;
    screeningReference?: string;
    sourceOfFunds?: string;
    sourceOfWealth?: string;
    validUntil?: string;
    notes?: string;
  },
) {
  if (!can(user, "reviewKyc")) throw new DomainError("forbidden");
  return withActor(user, async (trx): Promise<"applied" | "pending_approval"> => {
    const existing = await trx.selectFrom("kycChecks").selectAll().where("id", "=", kycId).executeTakeFirst();
    if (!existing) throw new DomainError("not_found");
    if (existing.status !== "pending") throw new DomainError("approval_decided");
    const needsSignOff = input.decision === "approved" && (input.risk === "high" || input.isPep);
    const values = {
      status: needsSignOff ? ("pending" as const) : input.decision,
      cddLevel: input.cddLevel,
      risk: input.risk,
      isPep: input.isPep,
      sanctionsResult: input.sanctionsResult,
      screeningProvider: input.screeningProvider ?? null,
      screeningReference: input.screeningReference ?? null,
      screenedAt: new Date(),
      sourceOfFunds: input.sourceOfFunds ?? existing.sourceOfFunds,
      sourceOfWealth: input.sourceOfWealth ?? existing.sourceOfWealth,
      validUntil: input.validUntil ?? null,
      notes: input.notes ?? existing.notes,
      reviewedBy: user.id,
      reviewedAt: new Date(),
    };
    await trx.updateTable("kycChecks").set(values).where("id", "=", kycId).execute();
    await audit(trx, user, "update", "kyc_check", kycId, {
      old: { status: existing.status },
      new: { status: values.status, risk: input.risk, isPep: input.isPep, sanctionsResult: input.sanctionsResult },
    });
    if (!needsSignOff) return "applied";
    // Check the approval would be valid now, so the reviewer hears about EDD or sanctions problems straight away.
    await trx.updateTable("kycChecks").set({ status: "approved" }).where("id", "=", kycId).execute();
    await trx.updateTable("kycChecks").set({ status: "pending" }).where("id", "=", kycId).execute();
    const contact = await trx
      .selectFrom("contacts")
      .leftJoin("users", "users.id", "contacts.ownerUserId")
      .select(["contacts.id", "contacts.fullName", "users.teamId"])
      .where("contacts.id", "=", existing.contactId)
      .executeTakeFirstOrThrow();
    await requestApproval(trx, user, {
      kind: "high_risk_kyc",
      entityType: "kyc_check",
      entityId: kycId,
      payload: {
        summary: `${contact.fullName} · ${input.isPep ? "PEP" : ""}${input.isPep && input.risk === "high" ? " · " : ""}${input.risk === "high" ? "high risk" : ""}`,
        link: `/contacts/${contact.id}`,
        teamId: contact.teamId,
        risk: input.risk,
        isPep: input.isPep,
      },
      note: input.notes ?? null,
    });
    return "pending_approval";
  });
}

/** Senior management's decision on a high-risk or PEP client. Withdrawing the request leaves the check pending. */
export async function applyHighRiskKyc(ctx: ApprovalContext) {
  const check = await ctx.trx.selectFrom("kycChecks").select(["id", "status", "notes"]).where("id", "=", ctx.entityId).executeTakeFirst();
  if (!check || check.status !== "pending") return;
  const cancelled = ctx.decider.id === ctx.requester.id && !ctx.approved;
  if (cancelled) return;
  const status = ctx.approved ? "approved" : "rejected";
  await ctx.trx.updateTable("kycChecks").set({ status }).where("id", "=", check.id).execute();
  await audit(ctx.trx, ctx.decider, "update", "kyc_check", check.id, { old: { status: "pending" }, new: { status, seniorSignOff: ctx.decider.id } });
}

/** Pending KYC requests for the compliance queue. */
export async function pendingKycChecks() {
  return getDb()
    .selectFrom("kycChecks")
    .innerJoin("contacts", "contacts.id", "kycChecks.contactId")
    .leftJoin("users", "users.id", "contacts.ownerUserId")
    .select([
      "kycChecks.id",
      "kycChecks.cddLevel",
      "kycChecks.createdAt",
      "contacts.id as contactId",
      "contacts.fullName",
      "users.fullName as ownerName",
    ])
    .where("kycChecks.status", "=", "pending")
    .orderBy("kycChecks.createdAt")
    .execute();
}
