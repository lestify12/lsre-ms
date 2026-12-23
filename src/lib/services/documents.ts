import "server-only";
import { addDays, todayInDubai } from "../format";
import { audit, getDb, withActor, type Trx } from "../db";
import type { AccessMode, CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { maxEncryptedBytes, putObject } from "../storage";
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
