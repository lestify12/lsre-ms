import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { audit, getDb, withActor } from "../db";
import { DomainError } from "../errors";
import type { HrViewer } from "../hris/access";
import { EDIT_STATUSES, buildDay, dubaiParts, hhmm, parseHhmm, summarize, type Day, type EditStatus } from "../hris/attendance";
import { datesBetween } from "../hris/leave";
import { hrCan } from "../hris/rules";

/**
 * HRIS attendance. The office bridge (tools/zkteco-bridge) reads the fingerprint machine and posts its people and
 * punches with a machine key; days are built from the punches when shown (rules in src/lib/hris/attendance.ts).
 */

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const pad = (n: number) => String(n).padStart(2, "0");

function need(viewer: HrViewer, permission: Parameters<typeof hrCan>[1]) {
  if (!hrCan(viewer, permission)) throw new DomainError("forbidden");
}

// ---- Machines ------------------------------------------------------------------------------------------------

export const deviceSchema = z.object({ name: z.string().trim().min(1, "required").max(80) });

/** A key for one office bridge. Returned once; only its hash is kept. */
export async function createDevice(viewer: HrViewer, input: z.output<typeof deviceSchema>) {
  need(viewer, "manageAccounts");
  const token = `lsrezk_${randomBytes(24).toString("base64url")}`;
  await withActor(viewer, async (trx) => {
    const row = await trx.insertInto("hrDevices").values({ name: input.name, tokenHash: hash(token), createdBy: viewer.id }).returning("id").executeTakeFirstOrThrow();
    await audit(trx, viewer, "insert", "hr_device", row.id, { new: { name: input.name } });
  });
  return token;
}

export async function revokeDevice(viewer: HrViewer, id: string) {
  need(viewer, "manageAccounts");
  await withActor(viewer, async (trx) => {
    await trx.updateTable("hrDevices").set({ revokedAt: new Date() }).where("id", "=", id).where("revokedAt", "is", null).execute();
    await audit(trx, viewer, "update", "hr_device", id, { new: { revoked: true } });
  });
}

export async function listDevices() {
  return getDb().selectFrom("hrDevices").select(["id", "name", "serial", "lastSyncAt", "lastError", "createdAt", "revokedAt"]).orderBy("createdAt", "desc").execute();
}

export async function lastSync() {
  const r = await getDb().selectFrom("hrDevices").select(sql<Date | null>`max(last_sync_at)`.as("at")).where("revokedAt", "is", null).executeTakeFirst();
  return r?.at ?? null;
}

const localTs = z.string().regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/);

export const ingestSchema = z.object({
  serial: z.string().trim().max(80).optional(),
  /** Everyone enrolled on the machine. */
  users: z.array(z.object({ id: z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1).max(40)), name: z.string().max(120).optional() })).max(5000).default([]),
  /** Punches in the machine's own clock (Dubai time), "YYYY-MM-DD HH:MM:SS". */
  punches: z.array(z.object({ id: z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1).max(40)), at: localTs })).max(50_000).default([]),
  /** The bridge's last problem talking to the machine, if any. */
  error: z.string().max(500).optional(),
});

/** Takes what the office bridge read from the machine. Returns how many punches were new. */
export async function ingestPunches(token: string, raw: unknown) {
  if (!/^lsrezk_[A-Za-z0-9_-]{20,60}$/.test(token)) throw new DomainError("unauthorized");
  const input = ingestSchema.parse(raw);
  const db = getDb();
  const device = await db.selectFrom("hrDevices").select(["id"]).where("tokenHash", "=", hash(token)).where("revokedAt", "is", null).executeTakeFirst();
  if (!device) throw new DomainError("unauthorized");

  const tooLate = Date.now() + 36 * 3600_000;
  const rows = input.punches
    .map((p) => ({ deviceUserId: p.id, ts: new Date(`${p.at.replace(" ", "T")}${p.at.length === 16 ? ":00" : ""}+04:00`), deviceId: device.id }))
    .filter((p) => !Number.isNaN(p.ts.getTime()) && p.ts.getTime() < tooLate && p.ts.getUTCFullYear() >= 2020);
  let inserted = 0;
  await db.transaction().execute(async (trx) => {
    for (let i = 0; i < rows.length; i += 1000) {
      const res = await trx.insertInto("hrPunches").values(rows.slice(i, i + 1000)).onConflict((oc) => oc.columns(["deviceUserId", "ts"]).doNothing()).executeTakeFirst();
      inserted += Number(res.numInsertedOrUpdatedRows ?? 0);
    }
    const users = [...new Map(input.users.map((u) => [u.id, u])).values()];
    for (let i = 0; i < users.length; i += 500) {
      await trx
        .insertInto("hrDeviceUsers")
        .values(users.slice(i, i + 500).map((u) => ({ deviceUserId: u.id, name: u.name?.trim() || null, deviceId: device.id, seenAt: new Date() })))
        .onConflict((oc) => oc.column("deviceUserId").doUpdateSet((eb) => ({ name: eb.ref("excluded.name"), deviceId: eb.ref("excluded.deviceId"), seenAt: eb.ref("excluded.seenAt") })))
        .execute();
    }
    await trx
      .updateTable("hrDevices")
      .set({ lastSyncAt: new Date(), serial: input.serial ?? null, lastError: input.error ?? null })
      .where("id", "=", device.id)
      .execute();
  });
  return { received: rows.length, inserted };
}

/** People on the machine who aren't linked to a staff record yet. */
export async function unlinkedDeviceUsers() {
  return getDb()
    .selectFrom("hrDeviceUsers as u")
    .leftJoin("hrEmployees as e", "e.deviceUserId", "u.deviceUserId")
    .select(["u.deviceUserId", "u.name", "u.seenAt"])
    .where("e.id", "is", null)
    .where("u.ignored", "=", false)
    .orderBy("u.name")
    .execute();
}

export async function linkDeviceUser(viewer: HrViewer, deviceUserId: string, employeeId: string) {
  need(viewer, "manageEmployees");
  await withActor(viewer, async (trx) => {
    const res = await trx.updateTable("hrEmployees").set({ deviceUserId, updatedAt: new Date() }).where("id", "=", employeeId).executeTakeFirst();
    if (!res.numUpdatedRows) throw new DomainError("not_found");
    await audit(trx, viewer, "update", "hr_employee", employeeId, { new: { deviceUserId } });
  });
}

export async function ignoreDeviceUser(viewer: HrViewer, deviceUserId: string) {
  need(viewer, "manageEmployees");
  await getDb().updateTable("hrDeviceUsers").set({ ignored: true }).where("deviceUserId", "=", deviceUserId).execute();
}

// ---- Building days -------------------------------------------------------------------------------------------

export function dubaiNow() {
  return dubaiParts(new Date());
}

/** The first day the machine has anything for; days before it show no data instead of absence. */
async function dataStart(): Promise<string | null> {
  const r = await getDb().selectFrom("hrPunches").select(sql<Date | null>`min(ts)`.as("first")).executeTakeFirst();
  return r?.first ? dubaiParts(r.first).day : null;
}

export type Person = {
  id: string;
  firstName: string;
  lastName: string;
  avatarColor: string;
  deviceUserId: string | null;
  hrRole: string;
  hireDate: string | null;
  status: string;
  departmentName: string | null;
  agent: boolean | null;
};

export function people() {
  return getDb()
    .selectFrom("hrEmployees as e")
    .leftJoin("hrDepartments as d", "d.code", "e.departmentCode")
    .select(["e.id", "e.firstName", "e.lastName", "e.avatarColor", "e.deviceUserId", "e.hrRole", "e.hireDate", "e.status", "d.name as departmentName", "d.agentRules as agent"]);
}

/** Days from `from` to `to` for each person, with everything that shapes them. */
export async function buildDays(persons: Person[], from: string, to: string): Promise<Map<string, Day[]>> {
  const db = getDb();
  const ids = persons.map((p) => p.id);
  const out = new Map<string, Day[]>();
  if (ids.length === 0) return out;
  const devIds = persons.map((p) => p.deviceUserId).filter((x): x is string => Boolean(x));
  const [start, holidays, events, leave, edits, punches] = await Promise.all([
    dataStart(),
    db.selectFrom("hrHolidays").select(["day", "name"]).where("day", ">=", from).where("day", "<=", to).execute(),
    db
      .selectFrom("hrEvents as ev")
      .innerJoin("hrEventAttendees as a", "a.eventId", "ev.id")
      .select(["a.employeeId", "ev.name", "ev.startDay", "ev.endDay"])
      .where("ev.endDay", ">=", from)
      .where("ev.startDay", "<=", to)
      .where("a.employeeId", "in", ids)
      .execute(),
    db
      .selectFrom("hrLeaveRequests as r")
      .innerJoin("hrLeaveTypes as t", "t.code", "r.typeCode")
      .select(["r.employeeId", "r.startDate", "r.endDate", "r.status", "t.name", "t.paid"])
      .where("r.status", "in", ["approved", "unpaid"])
      .where("r.endDate", ">=", from)
      .where("r.startDate", "<=", to)
      .where("r.employeeId", "in", ids)
      .execute(),
    db.selectFrom("hrAttendanceEdits").selectAll().where("day", ">=", from).where("day", "<=", to).where("employeeId", "in", ids).execute(),
    devIds.length
      ? db
          .selectFrom("hrPunches")
          .select(["deviceUserId", "ts"])
          .where("deviceUserId", "in", devIds)
          .where("ts", ">=", new Date(`${from}T00:00:00+04:00`))
          .where("ts", "<", new Date(new Date(`${to}T00:00:00+04:00`).getTime() + 86_400_000))
          .execute()
      : Promise.resolve([]),
  ]);
  const holidayBy = new Map(holidays.map((h) => [h.day, h.name]));
  const punchBy = new Map<string, number[]>();
  for (const p of punches) {
    const { day, minute } = dubaiParts(p.ts);
    const k = `${p.deviceUserId}|${day}`;
    punchBy.set(k, [...(punchBy.get(k) ?? []), minute]);
  }
  const editBy = new Map(edits.map((e) => [`${e.employeeId}|${e.day}`, e]));
  const now = dubaiNow();
  const days = datesBetween(from, to);
  for (const p of persons) {
    const tracked = Boolean(p.deviceUserId) && p.hrRole !== "director";
    const list = days.map((day) => {
      const e = editBy.get(`${p.id}|${day}`);
      const lv = leave.find((l) => l.employeeId === p.id && l.startDate <= day && l.endDate >= day);
      const ev = events.find((x) => x.employeeId === p.id && x.startDay <= day && x.endDay >= day);
      return buildDay({
        day,
        today: now.day,
        nowMin: now.minute,
        dataStart: start,
        hireDate: p.hireDate,
        tracked,
        agent: Boolean(p.agent),
        holiday: holidayBy.get(day) ?? null,
        event: ev?.name ?? null,
        leave: lv ? { typeName: lv.name, unpaid: lv.status === "unpaid" || !lv.paid } : null,
        edit: e ? { status: e.status as EditStatus, timeIn: parseHhmm(e.timeIn), timeOut: parseHhmm(e.timeOut), note: e.note } : null,
        punches: p.deviceUserId ? (punchBy.get(`${p.deviceUserId}|${day}`) ?? []) : [],
      });
    });
    out.set(p.id, list);
  }
  return out;
}

export function monthRange(year: number, month: number) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(last)}` };
}

/** One person's month: each day and the counts. Staff see their own; HR and management anyone's. */
export async function employeeMonth(viewer: HrViewer, employeeId: string, year: number, month: number) {
  if (viewer.employeeId !== employeeId) need(viewer, "seeEmployees");
  const person = await people().where("e.id", "=", employeeId).executeTakeFirst();
  if (!person) throw new DomainError("not_found");
  const { from, to } = monthRange(year, month);
  const days = (await buildDays([person], from, to)).get(person.id) ?? [];
  return { person, days, summary: summarize(days), tracked: Boolean(person.deviceUserId) && person.hrRole !== "director" };
}

/** Everyone's month (not leavers), with today's clocking, for Team Attendance. */
export async function teamMonth(viewer: HrViewer, year: number, month: number, q?: string) {
  need(viewer, "seeEmployees");
  let query = people().where("e.status", "!=", "terminated").orderBy("e.firstName").orderBy("e.lastName");
  const term = q?.trim();
  if (term) query = query.where(sql<string>`e.first_name || ' ' || e.last_name`, "ilike", `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const persons = await query.execute();
  const { from, to } = monthRange(year, month);
  const now = dubaiNow();
  const built = await buildDays(persons, from, to);
  const todayBuilt = now.day >= from && now.day <= to ? built : await buildDays(persons, now.day, now.day);
  return persons.map((p) => {
    const days = built.get(p.id) ?? [];
    const today = (todayBuilt.get(p.id) ?? []).find((d) => d.day === now.day) ?? null;
    return { ...p, summary: summarize(days), today, tracked: Boolean(p.deviceUserId) && p.hrRole !== "director" };
  });
}

/** Who is in today: counted present if they punched (or aren't on the machine), not on leave or off. */
export async function presentToday() {
  const persons = await people().where("e.status", "!=", "terminated").execute();
  const now = dubaiNow();
  const built = await buildDays(persons, now.day, now.day);
  const inToday = persons.filter((p) => {
    const d = built.get(p.id)?.[0];
    return d && ["present", "late", "in", "no_time_out", "no_time_in", "not_tracked"].includes(d.status);
  });
  return { present: inToday.length, total: persons.length };
}

// ---- HR's corrections ---------------------------------------------------------------------------------------

const time = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || null)
  .refine((v) => v === null || parseHhmm(v) !== null, "invalid");

export const editSchema = z
  .object({
    employeeId: z.uuid(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "required"),
    status: z.enum(EDIT_STATUSES),
    timeIn: time,
    timeOut: time,
    note: z
      .string()
      .trim()
      .max(300)
      .optional()
      .transform((v) => v || null),
  })
  .refine((v) => v.status !== "present" || !v.timeIn || !v.timeOut || parseHhmm(v.timeOut)! > parseHhmm(v.timeIn)!, { path: ["timeOut"], message: "invalid" });

export async function saveAttendanceEdit(viewer: HrViewer, input: z.output<typeof editSchema>) {
  need(viewer, "editAttendance");
  await withActor(viewer, async (trx) => {
    const emp = await trx.selectFrom("hrEmployees").select("id").where("id", "=", input.employeeId).executeTakeFirst();
    if (!emp) throw new DomainError("not_found");
    const present = input.status === "present";
    const values = { status: input.status, timeIn: present ? input.timeIn : null, timeOut: present ? input.timeOut : null, note: input.note, editedBy: viewer.id, updatedAt: new Date() };
    await trx
      .insertInto("hrAttendanceEdits")
      .values({ employeeId: input.employeeId, day: input.day, ...values })
      .onConflict((oc) => oc.columns(["employeeId", "day"]).doUpdateSet(values))
      .execute();
    await audit(trx, viewer, "update", "hr_attendance", input.employeeId, { new: input });
  });
}

/** Back to what the machine says for that day. */
export async function deleteAttendanceEdit(viewer: HrViewer, employeeId: string, day: string) {
  need(viewer, "editAttendance");
  await withActor(viewer, async (trx) => {
    const old = await trx.deleteFrom("hrAttendanceEdits").where("employeeId", "=", employeeId).where("day", "=", day).returningAll().executeTakeFirst();
    if (old) await audit(trx, viewer, "delete", "hr_attendance", employeeId, { old });
  });
}

// ---- Export --------------------------------------------------------------------------------------------------

const csvCell = (v: string | number | null | undefined) => {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV of everyone's days (Sundays left out), up to 3 months at a time. */
export async function attendanceCsv(viewer: HrViewer, from: string, to: string) {
  need(viewer, "seeEmployees");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) throw new DomainError("invalid_input");
  if (datesBetween(from, to).length > 93) throw new DomainError("invalid_input");
  const persons = await people().where("e.status", "!=", "terminated").orderBy("e.firstName").execute();
  const built = await buildDays(persons, from, to);
  const { DAY_STATUS_LABEL } = await import("../hris/attendance");
  const lines = [["Employee", "Department", "Date", "Weekday", "Status", "Time In", "Time Out", "Late (min)", "Worked (h)", "Note"].join(",")];
  for (const p of persons) {
    for (const d of built.get(p.id) ?? []) {
      if (d.status === "off" && new Date(`${d.day}T00:00:00Z`).getUTCDay() === 0) continue;
      if (d.status === "upcoming" || d.status === "no_data") continue;
      lines.push(
        [
          `${p.firstName} ${p.lastName}`.trim(),
          p.departmentName ?? "",
          d.day,
          new Date(`${d.day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
          DAY_STATUS_LABEL[d.status] || d.status,
          hhmm(d.timeIn) ?? "",
          hhmm(d.timeOut) ?? "",
          d.lateMin || "",
          d.workedMin == null ? "" : (d.workedMin / 60).toFixed(2),
          d.label ?? "",
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return lines.join("\r\n") + "\r\n";
}
