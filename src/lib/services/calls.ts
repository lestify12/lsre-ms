import type { Json, LeadStatus } from "../db-types";
import { conversationFromTranscript, detailsFromTranscript, summarizeCall, translateText, translateTurns, type CallDetails, type CallTurn } from "./call-ai";
import { applySuggestion, suggestionKey, suggestionsFor, type CallSuggestion, type LeadWants } from "./call-suggestions";
import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { audit, getDb, withActor, type Trx } from "../db";
import type { CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { addDays, todayInDubai } from "../format";
import { deleteObject, directUploadTarget, objectSize, putObject, storageDriver } from "../storage";
import { intakeLead } from "./lead-intake";
import { canAccessLead } from "./leads";
import { settingsRow } from "./meta-leads";
import type { GuardFlag } from "./ai-review";
import { normalizePhone } from "./social-funnel";

/**
 * Phone calls from the agents' Android phones. The LSRE Calls app is paired to one user with a short code from
 * the CRM, then reports each call (number, direction, start, length) and uploads the recording the phone's own
 * recorder saved. Each call is filed on the client's open lead; a number the CRM doesn't know becomes a new lead
 * for the Sales Director. Recordings are kept for RETENTION_DAYS, then deleted by the daily job.
 *
 * Who can listen: the agent on the call, sales managers of that agent's team, management and admins.
 */

export const RETENTION_DAYS = 365;
export const MAX_RECORDING_BYTES = 100 * 1024 * 1024;
const PAIRING_MINUTES = 10;
/** No 0/O, 1/I/L: easy to read off a screen and type on a phone. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const digits = (s: string) => s.replace(/\D/g, "");

// ---- Pairing ------------------------------------------------------------------------------------------------

function cleanCode(code: string) {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

function newCode() {
  const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return { code, shown: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: new Date(Date.now() + PAIRING_MINUTES * 60_000) };
}

function requireAdmin(user: CurrentUser) {
  if (user.role !== "admin") throw new DomainError("forbidden");
}

/**
 * A one-time code (valid PAIRING_MINUTES) that pairs a phone to `forUserId`: the phone's calls go under that user.
 * Only admins set phones up, so agents can't pair, move or unpair them.
 */
export async function createPairingCode(admin: CurrentUser, forUserId: string): Promise<{ code: string; expiresAt: Date }> {
  requireAdmin(admin);
  const target = await getDb().selectFrom("users").select(["id", "isActive"]).where("id", "=", forUserId).executeTakeFirst();
  if (!target?.isActive) throw new DomainError("not_found");
  const { code, shown, expiresAt } = newCode();
  const db = getDb();
  await db
    .deleteFrom("callPairingCodes")
    .where((eb) => eb.or([eb.and([eb("userId", "=", forUserId), eb("deviceId", "is", null)]), eb("expiresAt", "<", new Date())]))
    .execute();
  await db.insertInto("callPairingCodes").values({ codeHash: sha256(code), userId: forUserId, createdBy: admin.id, expiresAt }).execute();
  return { code: shown, expiresAt };
}

/** A one-time code that opens one paired phone's locked settings in the app (change folder, unpair). Admins only. */
export async function createUnlockCode(admin: CurrentUser, deviceId: string): Promise<{ code: string; expiresAt: Date }> {
  requireAdmin(admin);
  const db = getDb();
  const device = await db.selectFrom("callDevices").select(["id", "userId"]).where("id", "=", deviceId).where("revokedAt", "is", null).executeTakeFirst();
  if (!device) throw new DomainError("not_found");
  const { code, shown, expiresAt } = newCode();
  await db.deleteFrom("callPairingCodes").where((eb) => eb.or([eb("deviceId", "=", deviceId), eb("expiresAt", "<", new Date())])).execute();
  await db
    .insertInto("callPairingCodes")
    .values({ codeHash: sha256(code), userId: device.userId, deviceId, createdBy: admin.id, expiresAt })
    .execute();
  return { code: shown, expiresAt };
}

/** The phone checks an unlock code: true opens its settings. Each code works once, on that phone only. */
export async function unlockDevice(device: CallDevice, code: string) {
  const row = await getDb()
    .deleteFrom("callPairingCodes")
    .where("codeHash", "=", sha256(cleanCode(code)))
    .where("deviceId", "=", device.id)
    .returning(["expiresAt", "createdBy"])
    .executeTakeFirst();
  if (!row || new Date(row.expiresAt) < new Date()) throw new DomainError("invalid_input");
  await audit(getDb(), row.createdBy ? { id: row.createdBy } : null, "update", "call_device", device.id, { new: { unlocked: true } });
}

/** Exchanges a pairing code for a device token. The token is shown to the phone once; only its hash is kept. */
export async function pairDevice(code: string, deviceName: string): Promise<{ token: string; userName: string }> {
  const hash = sha256(cleanCode(code));
  return getDb()
    .transaction()
    .execute(async (trx) => {
      const row = await trx
        .deleteFrom("callPairingCodes")
        .where("codeHash", "=", hash)
        .where("deviceId", "is", null)
        .returning(["userId", "expiresAt", "createdBy"])
        .executeTakeFirst();
      if (!row || new Date(row.expiresAt) < new Date()) throw new DomainError("invalid_input");
      const user = await trx.selectFrom("users").select(["id", "fullName", "isActive"]).where("id", "=", row.userId).executeTakeFirstOrThrow();
      if (!user.isActive) throw new DomainError("forbidden");
      const token = randomBytes(32).toString("base64url");
      const device = await trx
        .insertInto("callDevices")
        .values({ userId: user.id, name: deviceName.trim().slice(0, 100) || "Android phone", tokenHash: sha256(token) })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, { id: row.createdBy ?? user.id }, "insert", "call_device", device.id, { new: { name: deviceName.slice(0, 100), userId: user.id } });
      return { token, userName: user.fullName };
    });
}

export type CallDevice = { id: string; userId: string; name: string };

/** The paired phone a request's `Authorization: Bearer <token>` belongs to, or null. */
export async function deviceFromRequest(request: Request): Promise<CallDevice | null> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (token.length < 20) return null;
  const row = await getDb()
    .selectFrom("callDevices")
    .innerJoin("users", "users.id", "callDevices.userId")
    .select(["callDevices.id", "callDevices.userId", "callDevices.name", "callDevices.lastSeenAt"])
    .where("callDevices.tokenHash", "=", sha256(token))
    .where("callDevices.revokedAt", "is", null)
    .where("users.isActive", "=", true)
    .executeTakeFirst();
  if (!row) return null;
  if (!row.lastSeenAt || Date.now() - new Date(row.lastSeenAt).getTime() > 5 * 60_000) {
    await getDb().updateTable("callDevices").set({ lastSeenAt: new Date() }).where("id", "=", row.id).execute();
  }
  return { id: row.id, userId: row.userId, name: row.name };
}

export type DeviceHealth = "ok" | "no_access" | "no_folder";

/** What the phone reports about itself on each check, shown to admins next to the phone. */
export async function reportHealth(device: CallDevice, health: DeviceHealth) {
  await getDb().updateTable("callDevices").set({ health, lastSeenAt: new Date() }).where("id", "=", device.id).execute();
}

/** Paired phones: everyone's for admins (with whose they are), otherwise the user's own. */
export async function listDevices(user: CurrentUser) {
  return getDb()
    .selectFrom("callDevices")
    .innerJoin("users", "users.id", "callDevices.userId")
    .select(["callDevices.id", "callDevices.name", "callDevices.label", "callDevices.createdAt", "callDevices.lastSeenAt", "callDevices.health", "callDevices.smsAccess", "callDevices.locationAccess", "users.fullName as userName"])
    .$if(user.role !== "admin", (qb) => qb.where("callDevices.userId", "=", user.id))
    .where("callDevices.revokedAt", "is", null)
    .orderBy(sql`coalesce(call_devices.label, users.full_name)`)
    .orderBy("callDevices.createdAt", "desc")
    .execute();
}

/** Names a phone (for example "Phone 1"); an empty name clears it. Admins only. */
export async function renameDevice(user: CurrentUser, deviceId: string, label: string | null) {
  requireAdmin(user);
  const clean = label?.trim().slice(0, 60) || null;
  await withActor(user, async (trx) => {
    const row = await trx.updateTable("callDevices").set({ label: clean }).where("id", "=", deviceId).returning("id").executeTakeFirst();
    if (!row) throw new DomainError("not_found");
    await audit(trx, user, "update", "call_device", deviceId, { new: { label: clean } });
  });
}

/** Unpairs a phone: its token stops working at once. Admins only. */
export async function revokeDevice(user: CurrentUser, deviceId: string) {
  requireAdmin(user);
  await withActor(user, async (trx) => {
    const row = await trx.selectFrom("callDevices").select(["id"]).where("id", "=", deviceId).executeTakeFirst();
    if (!row) throw new DomainError("not_found");
    await trx.updateTable("callDevices").set({ revokedAt: new Date() }).where("id", "=", deviceId).execute();
    await audit(trx, user, "update", "call_device", deviceId, { new: { revoked: true } });
  });
}

/** Deletes a call: its recording file, its entry on the client's timeline and the call itself. Admins only. */
export async function deleteCall(user: CurrentUser, recordingId: string) {
  requireAdmin(user);
  const key = await withActor(user, async (trx) => {
    const row = await trx
      .selectFrom("callRecordings")
      .select(["id", "storageKey", "activityId", "phone", "startedAt"])
      .where("id", "=", recordingId)
      .executeTakeFirst();
    if (!row) throw new DomainError("not_found");
    await trx.deleteFrom("callRecordings").where("id", "=", row.id).execute();
    if (row.activityId) await trx.deleteFrom("activities").where("id", "=", row.activityId).execute();
    await audit(trx, user, "delete", "call_recording", row.id, { old: { phone: row.phone, startedAt: row.startedAt } });
    return row.storageKey;
  });
  if (key) await deleteObject(key).catch(() => undefined);
}

// ---- Receiving calls ----------------------------------------------------------------------------------------

export const callReportSchema = z.object({
  /** The phone's own id for the call (its call-log id), so a retry doesn't file the call twice. */
  callId: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(40),
  direction: z.enum(["inbound", "outbound"]),
  startedAt: z.iso.datetime({ offset: true }),
  durationSec: z.number().int().min(0).max(24 * 3600),
  hasRecording: z.boolean(),
  mimeType: z
    .string()
    .regex(/^audio\/[a-z0-9.+-]+$/i)
    .max(60)
    .optional(),
  sizeBytes: z.number().int().positive().max(MAX_RECORDING_BYTES).optional(),
});
export type CallReport = z.infer<typeof callReportSchema>;

export type UploadTarget = { url: string; method: "PUT"; headers: Record<string, string> };

/**
 * Files a call the phone reports. With a recording, answers where to upload it (`upload`); the phone then calls
 * completeRecording. Without one, the call is filed at once. A call already filed answers `status: "done"`.
 */
export async function reportCall(
  device: CallDevice,
  input: CallReport,
  /** Where the phone uploads to when files go through the app (local storage): /api/calls/recordings/{id}/file. */
  localUploadUrl: (id: string) => string,
): Promise<{ id: string; status: "upload" | "done"; upload?: UploadTarget }> {
  const db = getDb();
  const existing = await db
    .selectFrom("callRecordings")
    .select(["id", "status", "storageKey"])
    .where("deviceId", "=", device.id)
    .where("deviceCallId", "=", input.callId)
    .executeTakeFirst();
  if (existing && existing.status !== "uploading") return { id: existing.id, status: "done" };
  if (existing) {
    // An upload that never finished: start it again.
    if (existing.storageKey) await deleteObject(existing.storageKey).catch(() => undefined);
    await db.deleteFrom("callRecordings").where("id", "=", existing.id).execute();
  }

  const phone = normalizePhone(input.phone) ?? (input.phone.trim() || "unknown");
  const values = {
    userId: device.userId,
    deviceId: device.id,
    deviceCallId: input.callId,
    phone,
    direction: input.direction,
    startedAt: new Date(input.startedAt),
    durationSec: input.durationSec,
    deleteAfter: addDays(todayInDubai(), RETENTION_DAYS),
  };

  if (!input.hasRecording) {
    const id = await withActor({ id: device.userId }, async (trx) => {
      const row = await trx.insertInto("callRecordings").values({ ...values, status: "no_recording" }).returning("id").executeTakeFirstOrThrow();
      await fileCall(trx, row.id);
      return row.id;
    });
    return { id, status: "done" };
  }

  const mimeType = input.mimeType ?? "audio/mp4";
  const target = await directUploadTarget(`calls/${device.userId}`, mimeType, 3600);
  const row = await db
    .insertInto("callRecordings")
    .values({ ...values, status: "uploading", mimeType, storageKey: target?.key ?? null, sizeBytes: input.sizeBytes ?? null })
    .returning("id")
    .executeTakeFirstOrThrow();
  const upload: UploadTarget = target
    ? { url: target.url, method: "PUT", headers: target.headers }
    : { url: localUploadUrl(row.id), method: "PUT", headers: { "Content-Type": mimeType } };
  return { id: row.id, status: "upload", upload };
}

async function uploadingRecording(device: CallDevice, recordingId: string) {
  const row = await getDb()
    .selectFrom("callRecordings")
    .select(["id", "status", "storageKey", "mimeType", "sizeBytes"])
    .where("id", "=", recordingId)
    .where("deviceId", "=", device.id)
    .executeTakeFirst();
  if (!row) throw new DomainError("not_found");
  return row;
}

/** The recording itself, when files go through the app (local storage only; with S3 the phone uploads directly). */
export async function storeRecordingFile(device: CallDevice, recordingId: string, bytes: Buffer) {
  if (storageDriver() === "s3") throw new DomainError("invalid_input");
  const row = await uploadingRecording(device, recordingId);
  if (row.status !== "uploading") throw new DomainError("invalid_input");
  if (bytes.length === 0 || bytes.length > MAX_RECORDING_BYTES) throw new DomainError("file_too_large");
  const key = await putObject(bytes, { encrypt: false, contentType: row.mimeType ?? "audio/mp4", prefix: `calls/${device.userId}` });
  if (row.storageKey) await deleteObject(row.storageKey).catch(() => undefined);
  await getDb().updateTable("callRecordings").set({ storageKey: key }).where("id", "=", row.id).execute();
}

/** The phone has uploaded the recording: check it arrived, then file the call. */
export async function completeRecording(device: CallDevice, recordingId: string) {
  const row = await uploadingRecording(device, recordingId);
  if (row.status !== "uploading") return;
  const size = row.storageKey ? await objectSize(row.storageKey) : null;
  if (size === null) throw new DomainError("upload_failed");
  if (size > MAX_RECORDING_BYTES) {
    await deleteObject(row.storageKey!).catch(() => undefined);
    throw new DomainError("file_too_large");
  }
  await withActor({ id: device.userId }, async (trx) => {
    await trx.updateTable("callRecordings").set({ status: "stored", sizeBytes: size }).where("id", "=", row.id).execute();
    await fileCall(trx, row.id);
  });
}

function formatDuration(sec: number) {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

/**
 * The client's lead for this number: the calling agent's own open lead first, then another open lead, then one in
 * the pool, then a closed one; newest first within each.
 */
async function leadForPhone(trx: Trx, phone: string, agentId: string): Promise<{ leadId: string | null; contactId: string | null }> {
  const d = digits(phone);
  if (d.length < 7) return { leadId: null, contactId: null };
  const contact = await trx
    .selectFrom("contacts")
    .select("id")
    .where((eb) =>
      eb.or([
        eb(sql`regexp_replace(coalesce(primary_phone, ''), '\\D', '', 'g')`, "=", d),
        eb(sql`regexp_replace(coalesce(whatsapp_phone, ''), '\\D', '', 'g')`, "=", d),
      ]),
    )
    .orderBy("createdAt", "desc")
    .execute();
  if (contact.length === 0) return { leadId: null, contactId: null };
  const ids = contact.map((c) => c.id);
  const lead = await trx
    .selectFrom("leads")
    .select(["id", "contactId"])
    .where("contactId", "in", ids)
    .orderBy(
      sql`case when status in ('converted', 'lost') then 3 when status = 'in_pool' then 2 when owner_user_id = ${agentId} then 0 else 1 end`,
    )
    .orderBy("createdAt", "desc")
    .executeTakeFirst();
  return { leadId: lead?.id ?? null, contactId: lead?.contactId ?? ids[0] };
}

/**
 * Puts a received call on the client's record: on their lead (or contact) as a call activity. A number the CRM
 * doesn't know becomes a new lead of the agent who took or made the call (the Sales Director if that agent left).
 */
async function fileCall(trx: Trx, recordingId: string) {
  const rec = await trx.selectFrom("callRecordings").selectAll().where("id", "=", recordingId).executeTakeFirstOrThrow();
  let { leadId, contactId } = await leadForPhone(trx, rec.phone, rec.userId);
  if (!leadId && !contactId && digits(rec.phone).length >= 7) {
    const settings = await settingsRow();
    const r = await intakeLead(
      trx,
      null,
      {
        name: `Caller ${rec.phone}`,
        phone: rec.phone,
        source: "phone_call",
        reference: digits(rec.phone),
        message: `${rec.direction === "inbound" ? "Called in" : "Called by an agent"} on ${new Date(rec.startedAt).toISOString().slice(0, 16).replace("T", " ")} UTC.`,
      },
      { teamId: null, mode: "pool", agentId: rec.userId, directorId: settings.salesDirectorId },
    );
    const lead =
      r.status === "created"
        ? { id: r.leadId }
        : await trx.selectFrom("leads").select("id").where("source", "=", "phone_call").where("sourceReference", "=", digits(rec.phone)).executeTakeFirst();
    leadId = lead?.id ?? null;
    if (leadId) contactId = (await trx.selectFrom("leads").select("contactId").where("id", "=", leadId).executeTakeFirst())?.contactId ?? null;
  }
  const label = rec.direction === "inbound" ? "Incoming call" : "Outgoing call";
  const activity = await trx
    .insertInto("activities")
    .values({
      type: "call",
      userId: rec.userId,
      leadId,
      contactId,
      subject: `${label} · ${formatDuration(rec.durationSec)}${rec.status === "no_recording" ? " · not recorded" : ""}`,
      completedAt: rec.startedAt,
      createdAt: rec.startedAt,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  // A call answered is contact with the client: it keeps the lead from going back to the pool.
  if (leadId && rec.durationSec > 0) {
    await trx
      .updateTable("leads")
      .set({ lastActivityAt: rec.startedAt })
      .where("id", "=", leadId)
      .where((eb) => eb.or([eb("lastActivityAt", "is", null), eb("lastActivityAt", "<", rec.startedAt)]))
      .execute();
  }
  await trx.updateTable("callRecordings").set({ leadId, contactId, activityId: activity.id }).where("id", "=", rec.id).execute();
}

// ---- Listening ----------------------------------------------------------------------------------------------

/** Who may hear a call: the agent on it; sales managers of that agent's team; management and admins. */
export function canHear(user: Pick<CurrentUser, "id" | "role" | "teamId">, callUserId: string, callUserTeamId: string | null) {
  if (user.role === "admin" || user.role === "management") return true;
  if (callUserId === user.id) return true;
  return user.role === "sales_manager" && user.teamId !== null && user.teamId === callUserTeamId;
}

export type CallRow = {
  id: string;
  phone: string;
  direction: string;
  startedAt: string;
  durationSec: number;
  status: string;
  summary: string | null;
  /** Only for someone allowed to hear the call. */
  transcript: string | null;
  /** The transcript in English, once someone asked for it. */
  transcriptEn: string | null;
  /** The call as a chat, Agent and Client; only for someone allowed to hear the call. */
  conversation: CallTurn[] | null;
  leadId: string | null;
  leadName: string | null;
  leadStatus: LeadStatus | null;
  agentId: string;
  agentName: string;
  canHear: boolean;
  /** What the client asked for that the lead doesn't say yet; only for someone allowed to hear the call. */
  suggestions: CallSuggestion[];
  /** Summarised before suggestions existed: a button can still look for them in the transcript. */
  canFindDetails: boolean;
  /** Guard: what the AI flagged in the call; only for someone allowed to hear it. */
  flags: GuardFlag[];
};

const LEAD_WANTS = [
  "leads.budgetMin",
  "leads.budgetMax",
  // Enum and uuid arrays come back from Postgres as text like "{}" unless cast, which breaks adding to them.
  sql<string[] | null>`leads.property_types::text[]`.as("propertyTypes"),
  "leads.bedroomsMin",
  "leads.bedroomsMax",
  sql<string[] | null>`leads.community_ids::text[]`.as("communityIds"),
  "leads.wantsReady",
  "leads.wantsOffplan",
  "leads.finance",
  "leads.purpose",
] as const;

/** A Postgres array as a list, also when it arrives as its text form ("{a,b}"). */
function pgList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string" && v.startsWith("{") && v.endsWith("}")) return v.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, "")).filter(Boolean);
  return [];
}

function leadWants(r: Record<string, unknown>): LeadWants {
  return {
    budgetMin: (r.budgetMin as string | null) ?? null,
    budgetMax: (r.budgetMax as string | null) ?? null,
    propertyTypes: pgList(r.propertyTypes) as LeadWants["propertyTypes"],
    bedroomsMin: (r.bedroomsMin as number | null) ?? null,
    bedroomsMax: (r.bedroomsMax as number | null) ?? null,
    communityIds: pgList(r.communityIds),
    wantsReady: (r.wantsReady as boolean | null) ?? null,
    wantsOffplan: (r.wantsOffplan as boolean | null) ?? null,
    finance: (r.finance as LeadWants["finance"]) ?? null,
    purpose: (r.purpose as string | null) ?? null,
  };
}

async function communitiesFor(details: (CallDetails | null)[]) {
  if (!details.some((d) => d?.community)) return [];
  return getDb().selectFrom("communities").select(["id", "name", "nameAr"]).execute();
}

/** Recent calls: on one lead, or everyone's this user may see (their own, their team's, or all). */
export async function listCalls(
  user: CurrentUser,
  options: { leadId?: string; limit?: number; q?: string; noLead?: boolean; mine?: boolean } = {},
): Promise<CallRow[]> {
  const q = options.q?.trim();
  const digits = q?.replace(/\D/g, "") ?? "";
  const rows = await getDb()
    .selectFrom("callRecordings")
    .innerJoin("users", "users.id", "callRecordings.userId")
    .leftJoin("leads", "leads.id", "callRecordings.leadId")
    .leftJoin("contacts", "contacts.id", "leads.contactId")
    .select([
      "callRecordings.id",
      "callRecordings.phone",
      "callRecordings.direction",
      "callRecordings.startedAt",
      "callRecordings.durationSec",
      "callRecordings.status",
      "callRecordings.summary",
      "callRecordings.transcript",
      "callRecordings.conversation",
      "callRecordings.transcriptEn",
      "callRecordings.aiDetails",
      "callRecordings.aiFlags",
      "callRecordings.leadId",
      ...LEAD_WANTS,
      "contacts.fullName as leadName",
      "leads.status as leadStatus",
      "users.id as agentId",
      "users.fullName as agentName",
      "users.teamId as agentTeamId",
    ])
    .where("callRecordings.status", "!=", "uploading")
    .$if(Boolean(options.leadId), (qb) => qb.where("callRecordings.leadId", "=", options.leadId!))
    .$if(Boolean(options.noLead), (qb) => qb.where("callRecordings.leadId", "is", null))
    .$if(Boolean(options.mine), (qb) => qb.where("users.id", "=", user.id))
    .$if(Boolean(q), (qb) =>
      qb.where((eb) => {
        const like = `%${q!.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const ors = [eb("contacts.fullName", "ilike", like), eb("callRecordings.summary", "ilike", like), eb("callRecordings.transcript", "ilike", like)];
        if (digits.length >= 4) ors.push(eb("callRecordings.phone", "like", `%${digits}%`));
        return eb.or(ors);
      }),
    )
    .$if(!options.leadId && user.role !== "admin" && user.role !== "management", (qb) =>
      user.role === "sales_manager" && user.teamId
        ? qb.where((eb) => eb.or([eb("users.teamId", "=", user.teamId), eb("users.id", "=", user.id)]))
        : qb.where("users.id", "=", user.id),
    )
    .orderBy("callRecordings.startedAt", "desc")
    .limit(options.limit ?? 100)
    .execute();
  const communities = await communitiesFor(rows.map((r) => r.aiDetails as CallDetails | null));
  return rows.map(({ agentTeamId, transcript, transcriptEn, conversation, aiDetails, aiFlags, ...row }) => {
    const { budgetMin, budgetMax, propertyTypes, bedroomsMin, bedroomsMax, communityIds, wantsReady, wantsOffplan, finance, purpose, ...r } = row;
    const hear = r.status === "stored" && canHear(user, r.agentId, agentTeamId);
    const lead = leadWants({ budgetMin, budgetMax, propertyTypes, bedroomsMin, bedroomsMax, communityIds, wantsReady, wantsOffplan, finance, purpose });
    return {
      ...r,
      startedAt: String(r.startedAt),
      canHear: hear,
      suggestions: hear && r.leadId ? suggestionsFor(aiDetails as CallDetails | null, lead, communities) : [],
      canFindDetails: hear && Boolean(r.leadId) && aiDetails === null && Boolean(transcript),
      transcript: hear ? transcript : null,
      transcriptEn: hear ? transcriptEn : null,
      conversation: hear ? ((conversation as unknown as CallTurn[] | null) ?? null) : null,
      flags: hear ? ((aiFlags as unknown as GuardFlag[] | null) ?? []) : [],
    };
  });
}

/**
 * "Summarize" on a call, for someone allowed to hear it: writes the summary and conversation now. A call summarised
 * before conversations existed gets just the conversation, from its saved transcript.
 */
export async function summarizeCallNow(user: CurrentUser, recordingId: string): Promise<"done" | "failed" | "skipped"> {
  const db = getDb();
  const row = await db
    .selectFrom("callRecordings")
    .innerJoin("users", "users.id", "callRecordings.userId")
    .select([
      "callRecordings.id",
      "callRecordings.status",
      "callRecordings.summary",
      "callRecordings.transcript",
      "callRecordings.conversation",
      "callRecordings.direction",
      "users.id as agentId",
      "users.teamId",
    ])
    .where("callRecordings.id", "=", recordingId)
    .executeTakeFirst();
  if (!row || row.status !== "stored") throw new DomainError("not_found");
  if (!canHear(user, row.agentId, row.teamId)) throw new DomainError("forbidden");
  if (!row.summary) return summarizeCall(row.id, { now: true });
  if (row.conversation || !row.transcript) return "skipped";
  const turns = await conversationFromTranscript(row.transcript, row.direction);
  if (!turns) return "failed";
  await db
    .updateTable("callRecordings")
    .set({ conversation: JSON.stringify(turns) as unknown as Json })
    .where("id", "=", row.id)
    .execute();
  return "done";
}

/** "Translate to English" on a call's chat or plain transcript, for someone allowed to hear it. */
export async function translateCall(user: CurrentUser, recordingId: string): Promise<"done" | "failed"> {
  const db = getDb();
  const row = await db
    .selectFrom("callRecordings")
    .innerJoin("users", "users.id", "callRecordings.userId")
    .select(["callRecordings.id", "callRecordings.status", "callRecordings.conversation", "callRecordings.transcript", "users.id as agentId", "users.teamId"])
    .where("callRecordings.id", "=", recordingId)
    .executeTakeFirst();
  if (!row || row.status !== "stored" || (!row.conversation && !row.transcript)) throw new DomainError("not_found");
  if (!canHear(user, row.agentId, row.teamId)) throw new DomainError("forbidden");
  if (!row.conversation) {
    const en = await translateText(row.transcript!);
    if (!en) return "failed";
    await db.updateTable("callRecordings").set({ transcriptEn: en }).where("id", "=", row.id).execute();
    return "done";
  }
  const turns = await translateTurns(row.conversation as unknown as CallTurn[]);
  if (!turns) return "failed";
  await db
    .updateTable("callRecordings")
    .set({ conversation: JSON.stringify(turns) as unknown as Json })
    .where("id", "=", row.id)
    .execute();
  return "done";
}

/** The recording file, for someone allowed to hear it. */
export async function recordingForPlayback(user: CurrentUser, recordingId: string) {
  const row = await getDb()
    .selectFrom("callRecordings")
    .innerJoin("users", "users.id", "callRecordings.userId")
    .select(["callRecordings.id", "callRecordings.storageKey", "callRecordings.mimeType", "callRecordings.status", "users.id as agentId", "users.teamId"])
    .where("callRecordings.id", "=", recordingId)
    .executeTakeFirst();
  if (!row || row.status !== "stored" || !row.storageKey) throw new DomainError("not_found");
  if (!canHear(user, row.agentId, row.teamId)) throw new DomainError("forbidden");
  await audit(getDb(), user, "view_sensitive", "call_recording", row.id);
  return { key: row.storageKey, mimeType: row.mimeType ?? "audio/mp4" };
}

// ---- Housekeeping -------------------------------------------------------------------------------------------

/** Daily: deletes recordings past their keep-until date, and uploads that never finished. */
export async function purgeOldCalls(): Promise<number> {
  const db = getDb();
  const rows = await db
    .selectFrom("callRecordings")
    .select(["id", "storageKey"])
    .where((eb) =>
      eb.or([
        eb("deleteAfter", "<", todayInDubai()),
        eb.and([eb("status", "=", "uploading"), eb("createdAt", "<", new Date(Date.now() - 2 * 86_400_000))]),
      ]),
    )
    .limit(1000)
    .execute();
  for (const r of rows) {
    if (r.storageKey) await deleteObject(r.storageKey).catch(() => undefined);
    await db.deleteFrom("callRecordings").where("id", "=", r.id).execute();
  }
  await db.deleteFrom("callPairingCodes").where("expiresAt", "<", new Date()).execute();
  return rows.length;
}

/** The call's row and lead, for the suggestion actions: refused unless the user may hear the call and edit the lead. */
async function callForLead(user: CurrentUser, recordingId: string) {
  const row = await getDb()
    .selectFrom("callRecordings")
    .innerJoin("users", "users.id", "callRecordings.userId")
    .innerJoin("leads", "leads.id", "callRecordings.leadId")
    .select(["callRecordings.id", "callRecordings.status", "callRecordings.transcript", "callRecordings.aiDetails", "leads.id as leadId", "users.id as agentId", "users.teamId", ...LEAD_WANTS])
    .where("callRecordings.id", "=", recordingId)
    .executeTakeFirst();
  if (!row || row.status !== "stored") throw new DomainError("not_found");
  if (!canHear(user, row.agentId, row.teamId)) throw new DomainError("forbidden");
  if (!(await canAccessLead(user, row.leadId, "write"))) throw new DomainError("forbidden");
  return row;
}

/** "Find what the client asked for" on a call summarised before suggestions existed. */
export async function findCallDetails(user: CurrentUser, recordingId: string): Promise<"done" | "failed"> {
  const row = await callForLead(user, recordingId);
  if (!row.transcript) throw new DomainError("not_found");
  const details = await detailsFromTranscript(row.transcript);
  if (!details) return "failed";
  await getDb()
    .updateTable("callRecordings")
    .set({ aiDetails: JSON.stringify(details) as unknown as Json })
    .where("id", "=", row.id)
    .execute();
  return "done";
}

/** Writes one suggestion from a call onto its lead. The key must name a suggestion the call still makes. */
export async function applyCallSuggestion(user: CurrentUser, recordingId: string, key: string): Promise<void> {
  const row = await callForLead(user, recordingId);
  const lead = leadWants(row);
  const details = row.aiDetails as CallDetails | null;
  const suggestion = suggestionsFor(details, lead, await communitiesFor([details])).find((s) => suggestionKey(s) === key);
  if (!suggestion) throw new DomainError("not_found");
  const set = applySuggestion(lead, suggestion);
  await withActor(user, async (trx) => {
    await trx.updateTable("leads").set(set).where("id", "=", row.leadId).execute();
    await audit(trx, user, "update", "lead", row.leadId, { new: { ...set, fromCall: row.id } });
  });
}
