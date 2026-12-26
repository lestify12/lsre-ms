import "server-only";
import { addDays, todayInDubai } from "../format";
import { audit, getDb, withActor, type Trx } from "../db";
import type { AccessMode, CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { deleteObject, maxEncryptedBytes, putObject } from "../storage";
import { feeRuleOr } from "./fee-rules";

export const DOCUMENT_TYPES = [
  "emirates_id",
  "passport",
  "visa",
  "trade_licence",
  "title_deed",
  "form_a",
  "form_b",
  "form_f",
  "form_i",
  "booking_form",
  "spa",
  "oqood",
  "noc",
  "broker_agreement",
  "permit",
  "receipt",
  "price_list",
  "brochure",
  "floor_plan",
  "other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Identity documents are always stored encrypted. */
export const SENSITIVE_TYPES: DocumentType[] = ["emirates_id", "passport", "visa"];

export type DocumentOwnerType = "contact" | "listing" | "property" | "project" | "developer" | "deal" | "user" | "company";

const MAX_BYTES = 15 * 1024 * 1024;

/** Stores a file and records it. Call inside a transaction. */
export async function storeDocument(
  trx: Trx,
  user: CurrentUser,
  input: {
    ownerType: DocumentOwnerType;
    ownerId: string;
    docType: DocumentType;
    file: File;
    isSensitive?: boolean;
    expiryDate?: string | null;
  },
): Promise<string> {
  if (input.file.size === 0) throw new DomainError("file_required");
  if (input.file.size > MAX_BYTES) throw new DomainError("file_too_large");
  const isSensitive = input.isSensitive || SENSITIVE_TYPES.includes(input.docType);
  // Encrypted files are decrypted by the app on every download, so on hosting with a response cap they must fit.
  if (isSensitive && input.file.size > maxEncryptedBytes()) throw new DomainError("encrypted_file_too_large");
  const bytes = Buffer.from(await input.file.arrayBuffer());
  const storageKey = await putObject(bytes, { encrypt: isSensitive, contentType: input.file.type });
  const { createHash } = await import("node:crypto");
  const retentionYears = await feeRuleOr("aml_record_retention_years", 5, trx);
  const doc = await trx
    .insertInto("documents")
    .values({
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      docType: input.docType,
      fileName: input.file.name.slice(0, 200) || "document",
      storageKey,
      mimeType: input.file.type || "application/octet-stream",
      sizeBytes: input.file.size,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      isSensitive,
      expiryDate: input.expiryDate ?? null,
      uploadedBy: user.id,
      retainUntil: addDays(todayInDubai(), Math.round(retentionYears * 365.25)),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await audit(trx, user, "insert", "document", doc.id, {
    new: { ownerType: input.ownerType, ownerId: input.ownerId, docType: input.docType, isSensitive },
  });
  return doc.id;
}

/** Files kept as anti-money-laundering records: those on clients and deals can't be deleted before their retention date. */
const RETAINED_OWNERS: DocumentOwnerType[] = ["contact", "deal"];

/**
 * Deletes a document and its stored file. The caller checks the user may change the record it belongs to.
 * Refused for client and deal files still inside their retention period, and for files a form or listing points at.
 */
export async function deleteDocument(user: CurrentUser, documentId: string) {
  const key = await withActor(user, async (trx) => {
    const doc = await trx.selectFrom("documents").selectAll().where("id", "=", documentId).executeTakeFirst();
    if (!doc) throw new DomainError("not_found");
    if (RETAINED_OWNERS.includes(doc.ownerType as DocumentOwnerType) && doc.retainUntil && doc.retainUntil > todayInDubai())
      throw new DomainError("document_retained", doc.retainUntil);
    const linked = await Promise.all([
      trx.selectFrom("contactIdentityDocuments").select("documentId").where("documentId", "=", documentId).executeTakeFirst(),
      trx.selectFrom("listings").select("id").where("sellerAgreementDocumentId", "=", documentId).executeTakeFirst(),
      trx.selectFrom("dealForms").select("documentId").where("documentId", "=", documentId).executeTakeFirst(),
    ]);
    if (linked.some(Boolean)) throw new DomainError("document_in_use");
    await trx.deleteFrom("documents").where("id", "=", documentId).execute();
    await audit(trx, user, "delete", "document", documentId, {
      old: { ownerType: doc.ownerType, ownerId: doc.ownerId, docType: doc.docType, fileName: doc.fileName, sha256: doc.sha256 },
    });
    return doc.storageKey;
  });
  // The record is gone; a file left behind by a failed delete is harmless and unreachable.
  await deleteObject(key).catch(() => undefined);
}

/** The record a document belongs to, for permission checks. */
export async function documentOwner(documentId: string) {
  return getDb().selectFrom("documents").select(["ownerType", "ownerId"]).where("id", "=", documentId).executeTakeFirst();
}

export async function uploadDocument(
  user: CurrentUser,
  input: Parameters<typeof storeDocument>[2],
): Promise<string> {
  return withActor(user, (trx) => storeDocument(trx, user, input));
}

export async function listDocuments(ownerType: DocumentOwnerType, ownerId: string) {
  return getDb()
    .selectFrom("documents")
    .leftJoin("users", "users.id", "documents.uploadedBy")
    .select([
      "documents.id",
      "documents.docType",
      "documents.fileName",
      "documents.sizeBytes",
      "documents.isSensitive",
      "documents.sharedWithClient",
      "documents.expiryDate",
      "documents.uploadedAt",
      "users.fullName as uploadedByName",
    ])
    .where("documents.ownerType", "=", ownerType)
    .where("documents.ownerId", "=", ownerId)
    .orderBy("documents.uploadedAt", "desc")
    .execute();
}

/**
 * Finds a document for download if `canAccessOwner` allows access to its owner record. Sensitive documents
 * (ID scans) need edit access to the owner, so agents cannot download a teammate's client's passport.
 * Every download of a sensitive document is written to the audit log.
 */
export async function readDocument(
  user: CurrentUser,
  documentId: string,
  canAccessOwner: (ownerType: string, ownerId: string, mode: AccessMode) => Promise<boolean>,
) {
  const doc = await getDb().selectFrom("documents").selectAll().where("id", "=", documentId).executeTakeFirst();
  if (!doc || !(await canAccessOwner(doc.ownerType, doc.ownerId, doc.isSensitive ? "write" : "read"))) throw new DomainError("not_found");
  if (doc.isSensitive) {
    await audit(getDb(), user, "view_sensitive", "document", doc.id, {
      new: { ownerType: doc.ownerType, ownerId: doc.ownerId, docType: doc.docType },
    });
  }
  return {
    storageKey: doc.storageKey,
    isSensitive: doc.isSensitive,
    fileName: doc.fileName,
    mimeType: doc.mimeType ?? "application/octet-stream",
  };
}
