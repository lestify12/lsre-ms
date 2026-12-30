import "server-only";
import { sql, type Transaction } from "kysely";
import { z } from "zod";
import type { DB } from "../db-types";
import { audit, getDb, withActor } from "../db";
import { DomainError } from "../errors";
import type { HrViewer } from "../hris/access";
import { balances, leaveDays, type LeaveStatus, type LeaveType } from "../hris/leave";
import { hrCan } from "../hris/rules";

/**
 * HRIS leave: staff ask, HR (or the IT Head) confirms, marks unpaid or rejects; HR can also record leave that was
 * already agreed. Balances come from the requests themselves (src/lib/hris/leave.ts has the rules).
 */

type Db = ReturnType<typeof getDb> | Transaction<DB>;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "required");
const reason = z
  .string()
  .trim()
  .max(1000)
  .optional()
  .transform((v) => v || null);

export const leaveRequestSchema = z
  .object({ typeCode: z.string().min(1, "required").max(20), startDate: date, endDate: date, reason })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "invalid" });

export const recordLeaveSchema = z
  .object({ employeeId: z.uuid("required"), typeCode: z.string().min(1, "required").max(20), startDate: date, endDate: date, reason })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "invalid" });

export const DECISIONS = ["approved", "unpaid", "rejected"] as const;
export type LeaveDecision = (typeof DECISIONS)[number];

export async function listLeaveTypes(db: Db = getDb()): Promise<LeaveType[]> {
  return db.selectFrom("hrLeaveTypes").select(["code", "name", "paid", "days", "minYears", "notOnProbation", "pool", "color"]).orderBy("sort").execute();
}

async function holidaySet(db: Db, from: string, to: string) {
  const rows = await db.selectFrom("hrHolidays").select("day").where("day", ">=", from).where("day", "<=", to).execute();
  return rows.map((r) => r.day);
}

/** Public holidays from a year before to a year after today, for counting days in the request form. */
export async function holidaysAround(today: string) {
  const y = Number(today.slice(0, 4));
  return holidaySet(getDb(), `${y - 1}-01-01`, `${y + 1}-12-31`);
}

/**
 * Balances of one person for the year (by the leave's start date), optionally leaving one request out. Service and
 * probation are judged on `on` (today, or the first day of the leave being checked).
 */
export async function employeeBalances(db: Db, employeeId: string, hireDate: string | null, year: number, skipId?: string, on: Date = new Date()) {
  const [types, rows, opening] = await Promise.all([
    listLeaveTypes(db),
    db
      .selectFrom("hrLeaveRequests")
      .select(["typeCode", "status", sql<string>`sum(days)`.as("days")])
      .where("employeeId", "=", employeeId)
      .where("status", "in", ["pending", "approved"])
      .where(sql<number>`extract(year from start_date)`, "=", year)
      .$if(Boolean(skipId), (q) => q.where("id", "!=", skipId!))
      .groupBy(["typeCode", "status"])
      .execute(),
    db.selectFrom("hrLeaveOpening").select(["typeCode", "used"]).where("employeeId", "=", employeeId).where("year", "=", year).execute(),
  ]);
  const taken: Record<string, number> = {};
  const pending: Record<string, number> = {};
  for (const o of opening) taken[o.typeCode] = (taken[o.typeCode] ?? 0) + Number(o.used);
  for (const r of rows) {
    const bucket = r.status === "pending" ? pending : taken;
    bucket[r.typeCode] = (bucket[r.typeCode] ?? 0) + Number(r.days);
  }
  return balances(types, hireDate, taken, pending, on);
}

async function employeeFor(db: Db, id: string) {
  const e = await db.selectFrom("hrEmployees").select(["id", "userId", "hireDate", "status", "firstName", "lastName"]).where("id", "=", id).executeTakeFirst();
  if (!e) throw new DomainError("not_found");
  return e;
}

/** Checks a request against the calendar, other leave and the balance; returns its working days. */
async function check(
  db: Db,
  emp: { id: string; hireDate: string | null },
  input: { typeCode: string; startDate: string; endDate: string },
  skipId?: string,
) {
  const type = await db.selectFrom("hrLeaveTypes").select(["code", "paid"]).where("code", "=", input.typeCode).executeTakeFirst();
  if (!type) throw new DomainError("invalid_input");
  const days = leaveDays(input.startDate, input.endDate, await holidaySet(db, input.startDate, input.endDate));
  if (days <= 0) throw new DomainError("leave_no_working_days");
  const clash = await db
    .selectFrom("hrLeaveRequests")
    .select("id")
    .where("employeeId", "=", emp.id)
    .where("status", "in", ["pending", "approved", "unpaid"])
    .where("startDate", "<=", input.endDate)
    .where("endDate", ">=", input.startDate)
    .$if(Boolean(skipId), (q) => q.where("id", "!=", skipId!))
    .executeTakeFirst();
  if (clash) throw new DomainError("leave_overlap");
  if (type.paid) {
    const startsOn = new Date(`${input.startDate}T00:00:00Z`);
    const bal = await employeeBalances(db, emp.id, emp.hireDate, Number(input.startDate.slice(0, 4)), skipId, startsOn > new Date() ? startsOn : new Date());
    const b = bal.find((x) => x.code === type.code);
    if (!b || (b.available ?? 0) < days) throw new DomainError("leave_no_balance");
  }
  return days;
}

// ---- Staff: own requests ------------------------------------------------------------------------------------

export async function submitLeave(viewer: HrViewer, input: z.output<typeof leaveRequestSchema>) {
  if (!viewer.employeeId) throw new DomainError("leave_no_record");
  return withActor(viewer, async (trx) => {
    const emp = await employeeFor(trx, viewer.employeeId!);
    if (emp.status === "terminated") throw new DomainError("forbidden");
    // One person's requests are checked one at a time, so two quick submits can't both pass the balance check.
    await sql`select pg_advisory_xact_lock(hashtext(${emp.id}))`.execute(trx);
    const days = await check(trx, emp, input);
    const row = await trx
      .insertInto("hrLeaveRequests")
      .values({ employeeId: emp.id, typeCode: input.typeCode, startDate: input.startDate, endDate: input.endDate, days: String(days), reason: input.reason, createdBy: viewer.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, viewer, "insert", "hr_leave_request", row.id, { new: { ...input, days } });
    return row.id;
  });
}

export async function cancelLeave(viewer: HrViewer, id: string) {
  await withActor(viewer, async (trx) => {
    const r = await trx.selectFrom("hrLeaveRequests").select(["employeeId", "status"]).where("id", "=", id).executeTakeFirst();
    if (!r || r.employeeId !== viewer.employeeId) throw new DomainError("not_found");
    if (r.status !== "pending") throw new DomainError("leave_not_pending");
    await trx.updateTable("hrLeaveRequests").set({ status: "cancelled", updatedAt: new Date() }).where("id", "=", id).execute();
    await audit(trx, viewer, "update", "hr_leave_request", id, { old: { status: "pending" }, new: { status: "cancelled" } });
  });
}

// ---- HR ------------------------------------------------------------------------------------------------------

export async function decideLeave(viewer: HrViewer, id: string, decision: LeaveDecision, note: string | null) {
  if (!hrCan(viewer, "approveLeave")) throw new DomainError("forbidden");
  await withActor(viewer, async (trx) => {
    const r = await trx
      .selectFrom("hrLeaveRequests as r")
      .innerJoin("hrEmployees as e", "e.id", "r.employeeId")
      .select(["r.status", "e.userId"])
      .where("r.id", "=", id)
      .forUpdate("r")
      .executeTakeFirst();
    if (!r) throw new DomainError("not_found");
    if (r.status !== "pending") throw new DomainError("leave_not_pending");
    if (r.userId === viewer.id) throw new DomainError("approval_not_self");
    await trx
      .updateTable("hrLeaveRequests")
      .set({ status: decision, decidedBy: viewer.id, decidedAt: new Date(), decisionNote: note, updatedAt: new Date() })
      .where("id", "=", id)
      .execute();
    await audit(trx, viewer, "update", "hr_leave_request", id, { old: { status: "pending" }, new: { status: decision, note } });
  });
}

/** Leave agreed outside the HRIS (or before it started): saved as approved straight away. */
export async function recordLeave(viewer: HrViewer, input: z.output<typeof recordLeaveSchema>) {
  if (!hrCan(viewer, "editAttendance")) throw new DomainError("forbidden");
  return withActor(viewer, async (trx) => {
    const emp = await employeeFor(trx, input.employeeId);
    await sql`select pg_advisory_xact_lock(hashtext(${emp.id}))`.execute(trx);
    const days = await check(trx, emp, input);
    const row = await trx
      .insertInto("hrLeaveRequests")
      .values({
        employeeId: emp.id,
        typeCode: input.typeCode,
        startDate: input.startDate,
        endDate: input.endDate,
        days: String(days),
        reason: input.reason,
        status: "approved",
        recordedByHr: true,
        decidedBy: viewer.id,
        decidedAt: new Date(),
        createdBy: viewer.id,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, viewer, "insert", "hr_leave_request", row.id, { new: { ...input, days, recordedByHr: true } });
    return row.id;
  });
}

/** Changes leave HR recorded (requests staff made are decided, not edited). */
export async function updateRecordedLeave(viewer: HrViewer, id: string, input: z.output<typeof leaveRequestSchema>) {
  if (!hrCan(viewer, "editAttendance")) throw new DomainError("forbidden");
  await withActor(viewer, async (trx) => {
    const old = await trx.selectFrom("hrLeaveRequests").selectAll().where("id", "=", id).executeTakeFirst();
    if (!old || !old.recordedByHr) throw new DomainError("not_found");
    const emp = await employeeFor(trx, old.employeeId);
    await sql`select pg_advisory_xact_lock(hashtext(${emp.id}))`.execute(trx);
    const days = await check(trx, emp, input, id);
    await trx
      .updateTable("hrLeaveRequests")
      .set({ typeCode: input.typeCode, startDate: input.startDate, endDate: input.endDate, reason: input.reason, days: String(days), updatedAt: new Date() })
      .where("id", "=", id)
      .execute();
    await audit(trx, viewer, "update", "hr_leave_request", id, { old, new: { ...input, days } });
  });
}

/** Removes decided leave (its days go back to the balance). Pending requests are decided instead. */
export async function deleteLeave(viewer: HrViewer, id: string) {
  if (!hrCan(viewer, "editAttendance")) throw new DomainError("forbidden");
  await withActor(viewer, async (trx) => {
    const old = await trx.selectFrom("hrLeaveRequests").selectAll().where("id", "=", id).executeTakeFirst();
    if (!old) return;
    if (old.status === "pending") throw new DomainError("approval_pending");
    await trx.deleteFrom("hrLeaveRequests").where("id", "=", id).execute();
    await audit(trx, viewer, "delete", "hr_leave_request", id, { old });
  });
}

export const openingSchema = z.object({
  employeeId: z.uuid(),
  typeCode: z.string().min(1).max(20),
  year: z.coerce.number().int().min(2020).max(2100),
  used: z.coerce.number().min(0).max(365),
});

/** Days a person had already taken this year before the HRIS. */
export async function setOpeningUsed(viewer: HrViewer, input: z.output<typeof openingSchema>) {
  if (!hrCan(viewer, "editAttendance")) throw new DomainError("forbidden");
  await withActor(viewer, async (trx) => {
    await employeeFor(trx, input.employeeId);
    await trx
      .insertInto("hrLeaveOpening")
      .values({ employeeId: input.employeeId, typeCode: input.typeCode, year: input.year, used: String(input.used) })
      .onConflict((oc) => oc.columns(["employeeId", "typeCode", "year"]).doUpdateSet({ used: String(input.used) }))
      .execute();
    await audit(trx, viewer, "update", "hr_leave_opening", input.employeeId, { new: input });
  });
}

// ---- Reading ------------------------------------------------------------------------------------------------

function requestQuery(db: Db) {
  return db
    .selectFrom("hrLeaveRequests as r")
    .innerJoin("hrEmployees as e", "e.id", "r.employeeId")
    .innerJoin("hrLeaveTypes as t", "t.code", "r.typeCode")
    .leftJoin("hrDepartments as d", "d.code", "e.departmentCode")
    .leftJoin("users as u", "u.id", "r.decidedBy")
    .select([
      "r.id",
      "r.employeeId",
      "r.typeCode",
      "r.startDate",
      "r.endDate",
      "r.days",
      "r.reason",
      "r.status",
      "r.recordedByHr",
      "r.decidedAt",
      "r.decisionNote",
      "r.createdAt",
      "e.firstName",
      "e.lastName",
      "e.employeeNo",
      "e.avatarColor",
      "e.userId",
      "e.hireDate",
      "d.name as departmentName",
      "t.name as typeName",
      "t.color as typeColor",
      "t.paid",
      "u.fullName as decidedByName",
    ]);
}

export type LeaveRow = Awaited<ReturnType<typeof listLeaveRequests>>[number];

/** Everyone's leave, for HR and management. */
export async function listLeaveRequests(viewer: HrViewer, filter: { status?: string; q?: string } = {}) {
  if (!hrCan(viewer, "seeEmployees")) throw new DomainError("forbidden");
  let q = requestQuery(getDb());
  if (filter.status === "pending") q = q.where("r.status", "=", "pending");
  else if (filter.status && filter.status !== "all") q = q.where("r.status", "=", filter.status);
  const term = filter.q?.trim();
  if (term) q = q.where(sql<string>`e.first_name || ' ' || e.last_name`, "ilike", `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const rows = await q
    .orderBy(sql`case when r.status = 'pending' then 0 else 1 end`)
    .orderBy("r.startDate", "desc")
    .limit(300)
    .execute();
  return rows.map((r) => ({ ...r, status: r.status as LeaveStatus }));
}

export async function getLeave(viewer: HrViewer, id: string) {
  const r = await requestQuery(getDb()).where("r.id", "=", id).executeTakeFirst();
  if (!r || (r.employeeId !== viewer.employeeId && !hrCan(viewer, "seeEmployees"))) throw new DomainError("not_found");
  return { ...r, status: r.status as LeaveStatus };
}

/** A person's own leave page (also shown on their profile to HR). */
export async function leaveSummary(employeeId: string, year: number) {
  const db = getDb();
  const emp = await employeeFor(db, employeeId);
  const [bal, requests] = await Promise.all([
    employeeBalances(db, emp.id, emp.hireDate, year),
    requestQuery(db).where("r.employeeId", "=", emp.id).orderBy("r.startDate", "desc").limit(100).execute(),
  ]);
  return { employee: emp, balances: bal, requests: requests.map((r) => ({ ...r, status: r.status as LeaveStatus })) };
}

export async function pendingLeaveCount() {
  const r = await getDb().selectFrom("hrLeaveRequests").select(sql<string>`count(*)`.as("n")).where("status", "=", "pending").executeTakeFirstOrThrow();
  return Number(r.n);
}

/** People on approved (or unpaid) leave on any day of a range. */
export async function whoIsOff(from: string, to: string) {
  return getDb()
    .selectFrom("hrLeaveRequests as r")
    .innerJoin("hrEmployees as e", "e.id", "r.employeeId")
    .innerJoin("hrLeaveTypes as t", "t.code", "r.typeCode")
    .select(["r.id", "r.employeeId", "r.startDate", "r.endDate", "e.firstName", "e.lastName", "e.avatarColor", "t.name as typeName", "t.color as typeColor"])
    .where("r.status", "in", ["approved", "unpaid"])
    .where("r.startDate", "<=", to)
    .where("r.endDate", ">=", from)
    .orderBy("r.startDate")
    .execute();
}
