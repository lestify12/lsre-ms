import "server-only";
import { z } from "zod";
import { audit, getDb, withActor, type Trx } from "../db";
import { DomainError } from "../errors";
import type { HrViewer } from "../hris/access";
import { ASSET_STATUSES, CONDITIONS, assetDescription, ddmmyyyy, defaultTerms, type AssetStatus, type LetterData, type LetterTerms } from "../hris/assets";
import { documentMime } from "../hris/documents";
import { hrCan } from "../hris/rules";
import { deleteObject, getObject, putObject } from "../storage";

/**
 * Company assets (HR and the IT Head). Giving an asset to someone makes a handover letter for them to sign; taking it
 * back makes a return acknowledgment. They sign on screen (drawn, or their saved signature) or HR uploads a paper copy.
 */

const MAX_PHOTO = 5 * 1024 * 1024;
const MAX_UPLOAD = 8 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function need(viewer: HrViewer) {
  if (!hrCan(viewer, "manageAssets")) throw new DomainError("forbidden");
}

const dubaiToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);
const date = z
  .string()
  .optional()
  .transform((v) => v || null)
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "invalid");
const amount = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? Number(v.replace(/,/g, "")) : null))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 100_000_000), "invalid");

export const assetSchema = z.object({
  name: z.string().trim().min(1, "required").max(120),
  category: text(60),
  serial: text(80),
  condition: z.enum(CONDITIONS).default("good"),
  purchaseDate: date,
  cost: amount,
  supplier: text(120),
  warrantyExpiry: date,
  notes: text(2000),
  photo: z.instanceof(File).optional(),
});
export type AssetInput = z.output<typeof assetSchema>;

async function storePhoto(file: File | undefined) {
  if (!file || file.size === 0) return null;
  const mime = documentMime(file.name);
  if (!mime?.startsWith("image/")) throw new DomainError("file_type_not_allowed");
  if (file.size > MAX_PHOTO) throw new DomainError("file_too_large");
  return { key: await putObject(Buffer.from(await file.arrayBuffer()), { encrypt: false, contentType: mime, prefix: "hris/assets" }), mime };
}

const details = (i: AssetInput) => ({
  name: i.name,
  category: i.category,
  serial: i.serial,
  condition: i.condition,
  purchaseDate: i.purchaseDate,
  cost: i.cost === null ? null : String(i.cost),
  supplier: i.supplier,
  warrantyExpiry: i.warrantyExpiry,
  notes: i.notes,
});

export async function createAsset(viewer: HrViewer, input: AssetInput) {
  need(viewer);
  const photo = await storePhoto(input.photo);
  try {
    return await withActor(viewer, async (trx) => {
      const row = await trx
        .insertInto("hrAssets")
        .values({ ...details(input), photoKey: photo?.key ?? null, photoMime: photo?.mime ?? null, createdBy: viewer.id })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx.insertInto("hrAssetEvents").values({ assetId: row.id, kind: "added", createdBy: viewer.id }).execute();
      await audit(trx, viewer, "insert", "hr_asset", row.id, { new: details(input) });
      return row.id;
    });
  } catch (e) {
    if (photo) await deleteObject(photo.key).catch(() => undefined);
    throw e;
  }
}

export async function updateAsset(viewer: HrViewer, id: string, input: AssetInput) {
  need(viewer);
  const old = await getDb().selectFrom("hrAssets").selectAll().where("id", "=", id).executeTakeFirst();
  if (!old) throw new DomainError("not_found");
  const photo = await storePhoto(input.photo);
  await withActor(viewer, async (trx) => {
    await trx
      .updateTable("hrAssets")
      .set({ ...details(input), ...(photo ? { photoKey: photo.key, photoMime: photo.mime } : {}), updatedAt: new Date() })
      .where("id", "=", id)
      .execute();
    await audit(trx, viewer, "update", "hr_asset", id, { old: { name: old.name, serial: old.serial, cost: old.cost }, new: details(input) });
  });
  if (photo && old.photoKey) await deleteObject(old.photoKey).catch(() => undefined);
}

export async function deleteAsset(viewer: HrViewer, id: string) {
  need(viewer);
  const old = await getDb().selectFrom("hrAssets").selectAll().where("id", "=", id).executeTakeFirst();
  if (!old) throw new DomainError("not_found");
  await withActor(viewer, async (trx) => {
    await trx.deleteFrom("hrAssets").where("id", "=", id).execute();
    await audit(trx, viewer, "delete", "hr_asset", id, { old: { tag: old.tag, name: old.name, serial: old.serial } });
  });
  if (old.photoKey) await deleteObject(old.photoKey).catch(() => undefined);
}

// ---- Giving, taking back, status ---------------------------------------------------------------------------------

async function companyInfo(trx: Trx) {
  const c = await trx.selectFrom("company").select(["legalName", "tradeLicenceNo"]).executeTakeFirst();
  return { company: c?.legalName || "Luxe Signature Real Estate L.L.C", licence: c?.tradeLicenceNo ?? "" };
}

async function letterBase(trx: Trx, asset: { name: string; category: string | null; serial: string | null; tag: string }, employeeId: string, day: string) {
  const e = await trx.selectFrom("hrEmployees").select(["firstName", "lastName", "jobTitle"]).where("id", "=", employeeId).executeTakeFirstOrThrow();
  return {
    ...(await companyInfo(trx)),
    date: ddmmyyyy(day),
    name: `${e.firstName} ${e.lastName}`.trim(),
    designation: e.jobTitle ?? "",
    item: asset.name,
    description: assetDescription(asset),
  };
}

export const assignSchema = z.object({
  assetId: z.uuid(),
  employeeId: z.uuid("required"),
  date: date,
  terms: z.enum(["general", "sim"]).optional(),
});

/** Gives an asset to someone and makes the handover letter for them to sign. */
export async function assignAsset(viewer: HrViewer, input: z.output<typeof assignSchema>) {
  need(viewer);
  const day = input.date ?? dubaiToday();
  return withActor(viewer, async (trx) => {
    const a = await trx.selectFrom("hrAssets").selectAll().where("id", "=", input.assetId).forUpdate().executeTakeFirst();
    if (!a) throw new DomainError("not_found");
    if (a.status !== "available") throw new DomainError("asset_not_available");
    const emp = await trx.selectFrom("hrEmployees").select(["id", "status"]).where("id", "=", input.employeeId).executeTakeFirst();
    if (!emp || emp.status === "terminated") throw new DomainError("not_found");
    await trx.updateTable("hrAssets").set({ status: "assigned", assignedTo: input.employeeId, assignedDate: day, updatedAt: new Date() }).where("id", "=", a.id).execute();
    await trx.insertInto("hrAssetEvents").values({ assetId: a.id, kind: "assigned", employeeId: input.employeeId, createdBy: viewer.id }).execute();
    const data: LetterData = { ...(await letterBase(trx, a, input.employeeId, day)), terms: input.terms ?? defaultTerms(a) };
    const letter = await trx
      .insertInto("hrAssetLetters")
      .values({ assetId: a.id, employeeId: input.employeeId, kind: "handover", data: JSON.stringify(data), createdBy: viewer.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, viewer, "update", "hr_asset", a.id, { new: { assignedTo: input.employeeId, assignedDate: day, letter: letter.id } });
    return letter.id;
  });
}

export const returnSchema = z.object({
  assetId: z.uuid(),
  date: date,
  condition: z.enum(CONDITIONS),
  after: z.enum(["available", "repair", "retired"]).default("available"),
  deduction: amount,
  notes: text(1000),
});

/** Takes an asset back and makes the return acknowledgment for the person to sign. */
export async function returnAsset(viewer: HrViewer, input: z.output<typeof returnSchema>) {
  need(viewer);
  const day = input.date ?? dubaiToday();
  return withActor(viewer, async (trx) => {
    const a = await trx.selectFrom("hrAssets").selectAll().where("id", "=", input.assetId).forUpdate().executeTakeFirst();
    if (!a) throw new DomainError("not_found");
    if (!a.assignedTo) throw new DomainError("asset_not_assigned");
    const holder = a.assignedTo;
    await trx
      .updateTable("hrAssets")
      .set({ status: input.after, condition: input.condition, assignedTo: null, assignedDate: null, updatedAt: new Date() })
      .where("id", "=", a.id)
      .execute();
    await trx
      .insertInto("hrAssetEvents")
      .values({ assetId: a.id, kind: "returned", employeeId: holder, note: input.notes, deduction: input.deduction === null ? null : String(input.deduction), createdBy: viewer.id })
      .execute();
    if (input.after !== "available") await trx.insertInto("hrAssetEvents").values({ assetId: a.id, kind: input.after, createdBy: viewer.id }).execute();
    const data: LetterData = {
      ...(await letterBase(trx, a, holder, day)),
      returnCondition: input.condition,
      ...(input.deduction ? { deduction: input.deduction } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
    };
    const letter = await trx
      .insertInto("hrAssetLetters")
      .values({ assetId: a.id, employeeId: holder, kind: "return", data: JSON.stringify(data), createdBy: viewer.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, viewer, "update", "hr_asset", a.id, { new: { returnedBy: holder, status: input.after, letter: letter.id } });
    return letter.id;
  });
}

export const statusSchema = z.object({
  assetId: z.uuid(),
  status: z.enum(["repair", "available", "lost", "retired"]),
  note: text(1000),
  vendor: text(120),
  cost: amount,
  deduction: amount,
});

/**
 * Repair keeps the asset with its holder; back from repair it returns to them (or to stock). Lost or retired ends the
 * assignment. Putting a held asset back in stock goes through "Take back" instead, for the return letter.
 */
export async function changeAssetStatus(viewer: HrViewer, input: z.output<typeof statusSchema>) {
  need(viewer);
  await withActor(viewer, async (trx) => {
    const a = await trx.selectFrom("hrAssets").selectAll().where("id", "=", input.assetId).forUpdate().executeTakeFirst();
    if (!a) throw new DomainError("not_found");
    let next: AssetStatus = input.status;
    let holder = a.assignedTo;
    if (input.status === "available") {
      if (a.status === "assigned") throw new DomainError("asset_not_available");
      if (holder) next = "assigned"; // back from repair, still theirs
    } else if (input.status !== "repair") holder = null;
    await trx
      .updateTable("hrAssets")
      .set({ status: next, assignedTo: holder, assignedDate: holder ? a.assignedDate : null, updatedAt: new Date() })
      .where("id", "=", a.id)
      .execute();
    await trx
      .insertInto("hrAssetEvents")
      .values({
        assetId: a.id,
        kind: input.status,
        employeeId: a.assignedTo,
        note: input.note,
        vendor: input.status === "repair" ? input.vendor : null,
        cost: input.status === "repair" && input.cost !== null ? String(input.cost) : null,
        deduction: input.status === "lost" && input.deduction !== null ? String(input.deduction) : null,
        createdBy: viewer.id,
      })
      .execute();
    await audit(trx, viewer, "update", "hr_asset", a.id, { old: { status: a.status, assignedTo: a.assignedTo }, new: { status: next, assignedTo: holder } });
  });
}

/** Makes the handover letter again for the current holder (e.g. other terms), replacing an unsigned one. */
export async function reissueHandover(viewer: HrViewer, assetId: string, terms: LetterTerms) {
  need(viewer);
  return withActor(viewer, async (trx) => {
    const a = await trx.selectFrom("hrAssets").selectAll().where("id", "=", assetId).executeTakeFirst();
    if (!a) throw new DomainError("not_found");
    if (!a.assignedTo) throw new DomainError("asset_not_assigned");
    await trx.deleteFrom("hrAssetLetters").where("assetId", "=", assetId).where("employeeId", "=", a.assignedTo).where("kind", "=", "handover").where("status", "=", "pending").execute();
    const data: LetterData = { ...(await letterBase(trx, a, a.assignedTo, a.assignedDate ?? dubaiToday())), terms };
    const letter = await trx
      .insertInto("hrAssetLetters")
      .values({ assetId, employeeId: a.assignedTo, kind: "handover", data: JSON.stringify(data), createdBy: viewer.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, viewer, "insert", "hr_asset_letter", letter.id, { new: { assetId, terms } });
    return letter.id;
  });
}

// ---- Reading ------------------------------------------------------------------------------------------------------

/** The latest handover letter of each asset's current holder, signed or not. */
function currentLetters(assetIds: string[]) {
  if (!assetIds.length) return Promise.resolve([]);
  return getDb()
    .selectFrom("hrAssetLetters as l")
    .innerJoin("hrAssets as a", (j) => j.onRef("a.id", "=", "l.assetId").onRef("a.assignedTo", "=", "l.employeeId"))
    .select(["l.id", "l.assetId", "l.status", "l.createdAt"])
    .where("l.kind", "=", "handover")
    .where("l.assetId", "in", assetIds)
    .orderBy("l.createdAt", "desc")
    .execute();
}

export async function listAssets(viewer: HrViewer, opts: { q?: string; status?: string } = {}) {
  need(viewer);
  let query = getDb()
    .selectFrom("hrAssets as a")
    .leftJoin("hrEmployees as e", "e.id", "a.assignedTo")
    .select(["a.id", "a.tag", "a.name", "a.category", "a.serial", "a.status", "a.condition", "a.cost", "a.assignedDate", "a.assignedTo", "e.firstName", "e.lastName", "e.avatarColor", "e.status as holderStatus"])
    .orderBy("a.name");
  if (opts.status && (ASSET_STATUSES as readonly string[]).includes(opts.status)) query = query.where("a.status", "=", opts.status);
  const term = opts.q?.trim();
  if (term) {
    const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    query = query.where((eb) => eb.or([eb("a.name", "ilike", like), eb("a.serial", "ilike", like), eb("a.tag", "ilike", like), eb("a.category", "ilike", like), eb("e.firstName", "ilike", like), eb("e.lastName", "ilike", like)]));
  }
  const rows = await query.execute();
  const letters = await currentLetters(rows.filter((r) => r.assignedTo).map((r) => r.id));
  return rows.map((r) => ({ ...r, letter: letters.find((l) => l.assetId === r.id) ?? null }));
}

export async function assetStats(viewer: HrViewer) {
  need(viewer);
  const rows = await getDb().selectFrom("hrAssets").select(["status", "cost"]).execute();
  return {
    total: rows.length,
    assigned: rows.filter((r) => r.status === "assigned").length,
    available: rows.filter((r) => r.status === "available").length,
    value: rows.filter((r) => r.status !== "retired" && r.status !== "lost").reduce((s, r) => s + Number(r.cost ?? 0), 0),
  };
}

export async function getAsset(viewer: HrViewer, id: string) {
  need(viewer);
  const db = getDb();
  const asset = await db
    .selectFrom("hrAssets as a")
    .leftJoin("hrEmployees as e", "e.id", "a.assignedTo")
    .selectAll("a")
    .select(["e.firstName", "e.lastName", "e.avatarColor", "e.jobTitle"])
    .where("a.id", "=", id)
    .executeTakeFirst();
  if (!asset) throw new DomainError("not_found");
  const [events, letters] = await Promise.all([
    db
      .selectFrom("hrAssetEvents as v")
      .leftJoin("hrEmployees as e", "e.id", "v.employeeId")
      .leftJoin("users as u", "u.id", "v.createdBy")
      .select(["v.id", "v.kind", "v.note", "v.vendor", "v.cost", "v.deduction", "v.createdAt", "e.firstName", "e.lastName", "u.fullName as byName"])
      .where("v.assetId", "=", id)
      .orderBy("v.createdAt", "desc")
      .execute(),
    db
      .selectFrom("hrAssetLetters as l")
      .innerJoin("hrEmployees as e", "e.id", "l.employeeId")
      .select(["l.id", "l.kind", "l.status", "l.signedAt", "l.signedWith", "l.createdAt", "l.employeeId", "e.firstName", "e.lastName"])
      .where("l.assetId", "=", id)
      .orderBy("l.createdAt", "desc")
      .execute(),
  ]);
  return { asset, events, letters };
}

/** Assets someone holds, with their handover letter. Own, or asset managers. */
export async function assetsHeldBy(viewer: HrViewer, employeeId: string) {
  if (viewer.employeeId !== employeeId && !hrCan(viewer, "manageAssets") && !hrCan(viewer, "manageEmployees")) throw new DomainError("forbidden");
  const rows = await getDb()
    .selectFrom("hrAssets")
    .select(["id", "tag", "name", "category", "serial", "status", "assignedDate"])
    .where("assignedTo", "=", employeeId)
    .orderBy("assignedDate", "desc")
    .execute();
  const letters = await currentLetters(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, letter: letters.find((l) => l.assetId === r.id) ?? null }));
}

/** Letters waiting for the signed-in person's signature. */
export async function myPendingLetters(viewer: HrViewer) {
  if (!viewer.employeeId) return [];
  return getDb()
    .selectFrom("hrAssetLetters")
    .select(["id", "kind", "data", "createdAt"])
    .where("employeeId", "=", viewer.employeeId)
    .where("status", "=", "pending")
    .orderBy("createdAt", "desc")
    .execute();
}

/** A letter for its person (to read and sign) or asset managers. */
export async function getLetter(viewer: HrViewer, id: string) {
  const l = await getDb()
    .selectFrom("hrAssetLetters as l")
    .innerJoin("hrEmployees as e", "e.id", "l.employeeId")
    .selectAll("l")
    .select(["e.signatureKey as savedSignatureKey"])
    .where("l.id", "=", id)
    .executeTakeFirst();
  if (!l || (l.employeeId !== viewer.employeeId && !hrCan(viewer, "manageAssets"))) throw new DomainError("not_found");
  const { savedSignatureKey, ...letter } = l;
  return { ...letter, data: l.data as LetterData, own: l.employeeId === viewer.employeeId, hasSavedSignature: Boolean(savedSignatureKey) };
}

// ---- Signing -------------------------------------------------------------------------------------------------------

export const signSchema = z.object({
  id: z.uuid(),
  mode: z.enum(["saved", "drawn"]),
  image: z.string().max(600_000).optional(),
});

export async function signLetter(viewer: HrViewer, input: z.output<typeof signSchema>) {
  const letter = await getDb().selectFrom("hrAssetLetters").selectAll().where("id", "=", input.id).executeTakeFirst();
  if (!letter || letter.employeeId !== viewer.employeeId) throw new DomainError("not_found");
  if (letter.status !== "pending") throw new DomainError("letter_not_pending");
  let png: Buffer;
  if (input.mode === "saved") {
    const e = await getDb().selectFrom("hrEmployees").select(["signatureKey", "signatureConsentAt"]).where("id", "=", letter.employeeId).executeTakeFirstOrThrow();
    if (!e.signatureKey || !e.signatureConsentAt) throw new DomainError("signature_not_saved");
    png = await getObject(e.signatureKey, { encrypted: true });
  } else {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(input.image ?? "");
    png = m ? Buffer.from(m[1], "base64") : Buffer.alloc(0);
    if (png.length < 200 || png.length > 300 * 1024 || !png.subarray(0, 8).equals(PNG)) throw new DomainError("signature_invalid");
  }
  // A copy, so removing the saved signature later doesn't touch signed letters.
  const key = await putObject(png, { encrypt: true, contentType: "image/png", prefix: `hris/letters/${letter.id}` });
  const e = await getDb().selectFrom("hrEmployees").select(["firstName", "lastName"]).where("id", "=", letter.employeeId).executeTakeFirstOrThrow();
  const signedName = `${e.firstName} ${e.lastName}`.trim();
  const done = await withActor(viewer, async (trx) => {
    const r = await trx
      .updateTable("hrAssetLetters")
      .set({ status: "signed", signatureKey: key, signedName, signedWith: input.mode, signedAt: new Date() })
      .where("id", "=", letter.id)
      .where("status", "=", "pending")
      .executeTakeFirst();
    if (Number(r.numUpdatedRows) === 0) return false;
    await audit(trx, viewer, "update", "hr_asset_letter", letter.id, { new: { status: "signed", signedWith: input.mode } });
    return true;
  });
  if (!done) {
    await deleteObject(key).catch(() => undefined);
    throw new DomainError("letter_not_pending");
  }
}

export const uploadSignedSchema = z.object({ id: z.uuid(), file: z.instanceof(File, { message: "required" }) });

/** HR: the letter was signed on paper; keep the scan and mark it signed. */
export async function uploadSignedLetter(viewer: HrViewer, input: z.output<typeof uploadSignedSchema>) {
  need(viewer);
  const letter = await getDb().selectFrom("hrAssetLetters").select(["id", "status"]).where("id", "=", input.id).executeTakeFirst();
  if (!letter) throw new DomainError("not_found");
  if (letter.status !== "pending") throw new DomainError("letter_not_pending");
  const mime = documentMime(input.file.name);
  if (!mime || !(mime === "application/pdf" || mime.startsWith("image/"))) throw new DomainError("file_type_not_allowed");
  if (input.file.size === 0) throw new DomainError("file_required");
  if (input.file.size > MAX_UPLOAD) throw new DomainError("file_too_large");
  const key = await putObject(Buffer.from(await input.file.arrayBuffer()), { encrypt: false, contentType: mime, prefix: `hris/letters/${letter.id}` });
  await withActor(viewer, async (trx) => {
    await trx.updateTable("hrAssetLetters").set({ status: "signed", signedWith: "upload", uploadKey: key, uploadMime: mime, signedAt: new Date() }).where("id", "=", letter.id).execute();
    await audit(trx, viewer, "update", "hr_asset_letter", letter.id, { new: { status: "signed", signedWith: "upload" } });
  });
}

export async function deleteLetter(viewer: HrViewer, id: string) {
  need(viewer);
  const l = await getDb().selectFrom("hrAssetLetters").selectAll().where("id", "=", id).executeTakeFirst();
  if (!l) throw new DomainError("not_found");
  await withActor(viewer, async (trx) => {
    await trx.deleteFrom("hrAssetLetters").where("id", "=", id).execute();
    await audit(trx, viewer, "delete", "hr_asset_letter", id, { old: { kind: l.kind, employeeId: l.employeeId, assetId: l.assetId, status: l.status } });
  });
  for (const k of [l.signatureKey, l.uploadKey]) if (k) await deleteObject(k).catch(() => undefined);
}

/** Files for the routes: a letter's signature image or uploaded scan, an asset's photo. */
export async function letterFile(viewer: HrViewer, id: string, which: "signature" | "upload") {
  const l = await getLetter(viewer, id);
  if (which === "signature") return l.signatureKey ? { bytes: await getObject(l.signatureKey, { encrypted: true }), mime: "image/png" } : null;
  return l.uploadKey ? { key: l.uploadKey, mime: l.uploadMime ?? "application/pdf" } : null;
}

export async function assetPhoto(viewer: HrViewer, id: string) {
  const a = await getDb().selectFrom("hrAssets").select(["photoKey", "photoMime", "assignedTo"]).where("id", "=", id).executeTakeFirst();
  if (!a || (!hrCan(viewer, "manageAssets") && a.assignedTo !== viewer.employeeId) || !a.photoKey) return null;
  return { key: a.photoKey, mime: a.photoMime ?? "image/jpeg" };
}
