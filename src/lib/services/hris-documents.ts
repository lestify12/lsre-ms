import "server-only";
import { z } from "zod";
import { audit, getDb, withActor } from "../db";
import { DomainError } from "../errors";
import type { HrViewer } from "../hris/access";
import { EXPIRY_SOON_DAYS, SIGNATURE_TERMS_TEXT, documentMime, isSensitiveCategory } from "../hris/documents";
import { hrCan } from "../hris/rules";
import { deleteObject, getObject, maxEncryptedBytes, putObject } from "../storage";

/**
 * HRIS documents (per staff record) and saved signatures. HR, Directors and the IT Head add and remove documents and
 * see everyone's; staff see their own and can add their own (e.g. a renewed visa). Identity documents and signatures
 * are stored encrypted.
 */

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_SIGNATURE_BYTES = 300 * 1024;

function need(viewer: HrViewer, permission: Parameters<typeof hrCan>[1]) {
  if (!hrCan(viewer, permission)) throw new DomainError("forbidden");
}

/** Own record, or HR/Directors/IT Head. */
function canReach(viewer: HrViewer, employeeId: string) {
  return viewer.employeeId === employeeId || hrCan(viewer, "manageEmployees");
}

const optionalDate = z
  .string()
  .optional()
  .transform((v) => v || null)
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "invalid");

export const documentSchema = z.object({
  employeeId: z.uuid(),
  category: z.string().trim().min(1, "required").max(60),
  name: z.string().trim().min(1, "required").max(120),
  expiryDate: optionalDate,
  file: z.instanceof(File, { message: "required" }),
});

export async function addDocument(viewer: HrViewer, input: z.output<typeof documentSchema>) {
  if (!canReach(viewer, input.employeeId)) throw new DomainError("forbidden");
  const emp = await getDb().selectFrom("hrEmployees").select("id").where("id", "=", input.employeeId).executeTakeFirst();
  if (!emp) throw new DomainError("not_found");
  const file = input.file;
  if (file.size === 0) throw new DomainError("file_required");
  if (file.size > MAX_BYTES) throw new DomainError("file_too_large");
  const mime = documentMime(file.name);
  if (!mime) throw new DomainError("file_type_not_allowed");
  const encrypted = isSensitiveCategory(input.category);
  if (encrypted && file.size > maxEncryptedBytes()) throw new DomainError("encrypted_file_too_large");
  const key = await putObject(Buffer.from(await file.arrayBuffer()), { encrypt: encrypted, contentType: mime, prefix: `hris/documents/${input.employeeId}` });
  try {
    return await withActor(viewer, async (trx) => {
      const row = await trx
        .insertInto("hrDocuments")
        .values({
          employeeId: input.employeeId,
          category: input.category,
          name: input.name,
          fileName: file.name.slice(0, 200) || "document",
          storageKey: key,
          mimeType: mime,
          sizeBytes: file.size,
          encrypted,
          expiryDate: input.expiryDate,
          uploadedBy: viewer.id,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, viewer, "insert", "hr_document", row.id, { new: { employeeId: input.employeeId, category: input.category, name: input.name, expiryDate: input.expiryDate } });
      return row.id;
    });
  } catch (e) {
    await deleteObject(key).catch(() => undefined);
    throw e;
  }
}

export const documentEditSchema = z.object({
  id: z.uuid(),
  category: z.string().trim().min(1, "required").max(60),
  name: z.string().trim().min(1, "required").max(120),
  expiryDate: optionalDate,
});

/** Changes the name, category or expiry date (HR). The file itself isn't replaced: add a new one instead. */
export async function updateDocument(viewer: HrViewer, input: z.output<typeof documentEditSchema>) {
  need(viewer, "manageEmployees");
  const old = await getDb().selectFrom("hrDocuments").select(["id", "category", "name", "expiryDate"]).where("id", "=", input.id).executeTakeFirst();
  if (!old) throw new DomainError("not_found");
  await withActor(viewer, async (trx) => {
    await trx.updateTable("hrDocuments").set({ category: input.category, name: input.name, expiryDate: input.expiryDate }).where("id", "=", input.id).execute();
    await audit(trx, viewer, "update", "hr_document", input.id, { old, new: input });
  });
}

export async function deleteDocument(viewer: HrViewer, id: string) {
  need(viewer, "manageEmployees");
  const doc = await getDb().selectFrom("hrDocuments").selectAll().where("id", "=", id).executeTakeFirst();
  if (!doc) throw new DomainError("not_found");
  await withActor(viewer, async (trx) => {
    await trx.deleteFrom("hrDocuments").where("id", "=", id).execute();
    await audit(trx, viewer, "delete", "hr_document", id, { old: { employeeId: doc.employeeId, category: doc.category, name: doc.name, fileName: doc.fileName } });
  });
  await deleteObject(doc.storageKey).catch(() => undefined);
}

export async function listDocuments(viewer: HrViewer, employeeId: string) {
  if (!canReach(viewer, employeeId)) throw new DomainError("forbidden");
  return getDb()
    .selectFrom("hrDocuments as d")
    .leftJoin("users as u", "u.id", "d.uploadedBy")
    .select(["d.id", "d.category", "d.name", "d.fileName", "d.mimeType", "d.sizeBytes", "d.encrypted", "d.expiryDate", "d.createdAt", "u.fullName as uploadedByName"])
    .where("d.employeeId", "=", employeeId)
    .orderBy("d.category")
    .orderBy("d.createdAt", "desc")
    .execute();
}

/** A document's file, for the download route. */
export async function readDocument(viewer: HrViewer, id: string) {
  const doc = await getDb().selectFrom("hrDocuments").selectAll().where("id", "=", id).executeTakeFirst();
  if (!doc || !canReach(viewer, doc.employeeId)) throw new DomainError("not_found");
  return doc;
}

/** Everyone's documents (not leavers), for HR's Documents page; `expiring` keeps those expired or due within 60 days. */
export async function allDocuments(viewer: HrViewer, opts: { q?: string; expiring?: boolean; today: string }) {
  need(viewer, "manageEmployees");
  let query = getDb()
    .selectFrom("hrDocuments as d")
    .innerJoin("hrEmployees as e", "e.id", "d.employeeId")
    .select(["d.id", "d.category", "d.name", "d.fileName", "d.expiryDate", "d.createdAt", "e.id as employeeId", "e.firstName", "e.lastName", "e.avatarColor", "e.employeeNo"])
    .where("e.status", "!=", "terminated");
  if (opts.expiring) {
    const until = new Date(Date.parse(`${opts.today}T00:00:00Z`) + EXPIRY_SOON_DAYS * 86_400_000).toISOString().slice(0, 10);
    query = query.where("d.expiryDate", "is not", null).where("d.expiryDate", "<=", until);
  }
  const term = opts.q?.trim();
  if (term) {
    const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    query = query.where((eb) => eb.or([eb("d.name", "ilike", like), eb("d.category", "ilike", like), eb("e.firstName", "ilike", like), eb("e.lastName", "ilike", like)]));
  }
  return query.orderBy(opts.expiring ? "d.expiryDate" : "d.createdAt", opts.expiring ? "asc" : "desc").limit(500).execute();
}

/** How many documents are expired or expire within 60 days (staff still here). */
export async function expiringCount(today: string) {
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + EXPIRY_SOON_DAYS * 86_400_000).toISOString().slice(0, 10);
  const r = await getDb()
    .selectFrom("hrDocuments as d")
    .innerJoin("hrEmployees as e", "e.id", "d.employeeId")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("e.status", "!=", "terminated")
    .where("d.expiryDate", "is not", null)
    .where("d.expiryDate", "<=", until)
    .executeTakeFirst();
  return Number(r?.n ?? 0);
}

// ---- Saved signature ------------------------------------------------------------------------------------------

export const signatureSchema = z.object({
  image: z.string().max(600_000),
  consent: z.string().optional(),
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Saves the signed-in person's drawn signature (a PNG data URL) with their agreement to the terms. */
export async function saveSignature(viewer: HrViewer, input: { image: string; consent?: string }) {
  if (!viewer.employeeId) throw new DomainError("forbidden");
  if (input.consent !== "on") throw new DomainError("signature_consent_required");
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(input.image);
  const bytes = m ? Buffer.from(m[1], "base64") : null;
  if (!bytes || bytes.length < 200 || bytes.length > MAX_SIGNATURE_BYTES || !bytes.subarray(0, 8).equals(PNG)) throw new DomainError("signature_invalid");
  const employeeId = viewer.employeeId;
  const old = await getDb().selectFrom("hrEmployees").select("signatureKey").where("id", "=", employeeId).executeTakeFirstOrThrow();
  const key = await putObject(bytes, { encrypt: true, contentType: "image/png", prefix: `hris/signatures/${employeeId}` });
  await withActor(viewer, async (trx) => {
    await trx.updateTable("hrEmployees").set({ signatureKey: key, signatureConsentAt: new Date(), signatureConsentTerms: SIGNATURE_TERMS_TEXT }).where("id", "=", employeeId).execute();
    await audit(trx, viewer, "update", "hr_employee", employeeId, { new: { signature: "saved", consent: true } });
  });
  if (old.signatureKey) await deleteObject(old.signatureKey).catch(() => undefined);
}

export async function removeSignature(viewer: HrViewer) {
  if (!viewer.employeeId) throw new DomainError("forbidden");
  const employeeId = viewer.employeeId;
  const old = await getDb().selectFrom("hrEmployees").select("signatureKey").where("id", "=", employeeId).executeTakeFirstOrThrow();
  if (!old.signatureKey) return;
  await withActor(viewer, async (trx) => {
    await trx.updateTable("hrEmployees").set({ signatureKey: null, signatureConsentAt: null, signatureConsentTerms: null }).where("id", "=", employeeId).execute();
    await audit(trx, viewer, "update", "hr_employee", employeeId, { new: { signature: "removed", consent: false } });
  });
  await deleteObject(old.signatureKey).catch(() => undefined);
}

export async function signatureInfo(viewer: HrViewer, employeeId: string) {
  if (!canReach(viewer, employeeId)) throw new DomainError("forbidden");
  const r = await getDb().selectFrom("hrEmployees").select(["signatureKey", "signatureConsentAt"]).where("id", "=", employeeId).executeTakeFirst();
  if (!r) throw new DomainError("not_found");
  return { saved: Boolean(r.signatureKey), consentAt: r.signatureConsentAt };
}

/** The saved signature image (own, or HR/Directors/IT Head). */
export async function readSignature(viewer: HrViewer, employeeId: string): Promise<Buffer | null> {
  if (!canReach(viewer, employeeId)) throw new DomainError("not_found");
  const r = await getDb().selectFrom("hrEmployees").select("signatureKey").where("id", "=", employeeId).executeTakeFirst();
  if (!r?.signatureKey) return null;
  return getObject(r.signatureKey, { encrypted: true });
}
