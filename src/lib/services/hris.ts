import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { audit, getDb, withActor } from "../db";
import { DomainError } from "../errors";
import type { HrViewer } from "../hris/access";
import { EMPLOYEE_STATUSES, HR_ROLES, effectiveStatus, hrCan, type EmployeeStatus, type HrRole } from "../hris/rules";

/**
 * HRIS core: staff records (one per person, linked to their CRM sign-in), departments, public holidays and company
 * events. Who may do what is in src/lib/hris/rules.ts.
 */

const AVATAR_COLORS = ["#1f3a5f", "#7c3aed", "#0d9488", "#db2777", "#ea580c", "#0891b2", "#4f46e5", "#16a34a", "#c2410c", "#9333ea"];

function need(viewer: HrViewer, permission: Parameters<typeof hrCan>[1]) {
  if (!hrCan(viewer, permission)) throw new DomainError("forbidden");
}

// ---- Departments --------------------------------------------------------------------------------------------

export async function listDepartments() {
  return getDb().selectFrom("hrDepartments").select(["code", "name", "color", "agentRules"]).orderBy("sort").orderBy("name").execute();
}

// ---- Staff records ------------------------------------------------------------------------------------------

export type EmployeeRow = Awaited<ReturnType<typeof listEmployees>>[number];

export async function listEmployees(viewer: HrViewer, filter: { q?: string; dept?: string; role?: string; status?: string } = {}) {
  need(viewer, "seeEmployees");
  let query = getDb()
    .selectFrom("hrEmployees as e")
    .leftJoin("hrDepartments as d", "d.code", "e.departmentCode")
    .leftJoin("users as u", "u.id", "e.userId")
    .select([
      "e.id",
      "e.employeeNo",
      "e.firstName",
      "e.lastName",
      "e.email",
      "e.phone",
      "e.jobTitle",
      "e.departmentCode",
      "e.hrRole",
      "e.status",
      "e.hireDate",
      "e.avatarColor",
      "e.userId",
      "d.name as departmentName",
      "d.color as departmentColor",
      "u.role as crmRole",
    ])
    .orderBy("e.firstName")
    .orderBy("e.lastName");
  const q = filter.q?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    query = query.where((eb) =>
      eb.or([
        eb(sql<string>`e.first_name || ' ' || e.last_name`, "ilike", like),
        eb("e.email", "ilike", like),
        eb("e.employeeNo", "ilike", like),
        eb("e.jobTitle", "ilike", like),
      ]),
    );
  }
  if (filter.dept) query = filter.dept === "none" ? query.where("e.departmentCode", "is", null) : query.where("e.departmentCode", "=", filter.dept);
  if (filter.role && (HR_ROLES as readonly string[]).includes(filter.role)) query = query.where("e.hrRole", "=", filter.role);
  const rows = await query.execute();
  const now = new Date();
  const withStatus = rows.map((r) => ({ ...r, effectiveStatus: effectiveStatus(r, now), hrRole: r.hrRole as HrRole }));
  return filter.status ? withStatus.filter((r) => r.effectiveStatus === filter.status) : withStatus;
}

/** A staff record with what the profile page shows. Plain staff may open only their own. */
export async function getEmployeeProfile(viewer: HrViewer, id: string) {
  const own = viewer.employeeId === id;
  if (!own && !hrCan(viewer, "seeEmployees")) throw new DomainError("forbidden");
  const db = getDb();
  const e = await db
    .selectFrom("hrEmployees as e")
    .leftJoin("hrDepartments as d", "d.code", "e.departmentCode")
    .leftJoin("hrEmployees as m", "m.id", "e.managerId")
    .leftJoin("users as u", "u.id", "e.userId")
    .selectAll("e")
    .select([
      "d.name as departmentName",
      "d.color as departmentColor",
      sql<string | null>`nullif(trim(m.first_name || ' ' || m.last_name), '')`.as("managerName"),
      "u.email as accountEmail",
      "u.role as crmRole",
      "u.isActive as accountActive",
    ])
    .where("e.id", "=", id)
    .executeTakeFirst();
  if (!e) throw new DomainError("not_found");
  const reports = await db
    .selectFrom("hrEmployees")
    .select(["id", "firstName", "lastName", "jobTitle", "avatarColor"])
    .where("managerId", "=", id)
    .where("status", "!=", "terminated")
    .orderBy("firstName")
    .execute();
  // Pay is for the person, payroll and HR only.
  const seePay = own || hrCan(viewer, "seePayroll");
  return {
    ...e,
    hrRole: e.hrRole as HrRole,
    effectiveStatus: effectiveStatus(e),
    baseSalary: seePay ? e.baseSalary : null,
    housingAllowance: seePay ? e.housingAllowance : null,
    otherAllowance: seePay ? e.otherAllowance : null,
    reports,
    own,
  };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));
const optionalDate = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "invalid");
const money = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v) => (v === undefined || v === "" ? 0 : Number(String(v).replace(/,/g, ""))))
  .refine((v) => Number.isFinite(v) && v >= 0 && v < 10_000_000, "invalid");

export const employeeSchema = z.object({
  firstName: z.string().trim().min(1, "required").max(80),
  lastName: z.string().trim().max(80).optional().default(""),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || z.email().safeParse(v).success, "invalid_email"),
  phone: optionalText(40),
  dateOfBirth: optionalDate,
  jobTitle: optionalText(120),
  departmentCode: optionalText(30),
  managerId: z
    .string()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || z.uuid().safeParse(v).success, "invalid"),
  hrRole: z.enum(HR_ROLES).optional(),
  status: z.enum(EMPLOYEE_STATUSES).default("active"),
  hireDate: optionalDate,
  deviceUserId: optionalText(40),
  baseSalary: money,
  housingAllowance: money,
  otherAllowance: money,
  inPayroll: z
    .union([z.literal("on"), z.literal("true"), z.literal("1"), z.boolean()])
    .optional()
    .transform((v) => v === true || v === "on" || v === "true" || v === "1"),
});
export type EmployeeInput = z.output<typeof employeeSchema>;

/** Adds or changes a staff record. HR roles are changed only by those who manage accounts. Returns the record's id. */
export async function saveEmployee(viewer: HrViewer, id: string | null, input: EmployeeInput): Promise<string> {
  need(viewer, "manageEmployees");
  if (input.managerId && input.managerId === id) throw new DomainError("invalid_input");
  return withActor(viewer, async (trx) => {
    const old = id ? await trx.selectFrom("hrEmployees").selectAll().where("id", "=", id).executeTakeFirst() : null;
    if (id && !old) throw new DomainError("not_found");
    const roleChange = input.hrRole !== undefined && input.hrRole !== (old?.hrRole ?? "employee");
    if (roleChange && !hrCan(viewer, "manageAccounts")) throw new DomainError("forbidden");
    const values = {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      dateOfBirth: input.dateOfBirth,
      jobTitle: input.jobTitle,
      departmentCode: input.departmentCode,
      managerId: input.managerId,
      status: input.status,
      hireDate: input.hireDate,
      deviceUserId: input.deviceUserId,
      // Pay is changed only by those who see payroll.
      ...(hrCan(viewer, "seePayroll")
        ? {
            baseSalary: String(input.baseSalary),
            housingAllowance: String(input.housingAllowance),
            otherAllowance: String(input.otherAllowance),
            inPayroll: input.inPayroll,
          }
        : {}),
      ...(roleChange ? { hrRole: input.hrRole } : {}),
      updatedAt: new Date(),
    };
    if (old) {
      await trx.updateTable("hrEmployees").set(values).where("id", "=", old.id).execute();
      await audit(trx, viewer, "update", "hr_employee", old.id, { old, new: values });
      return old.id;
    }
    const count = await trx.selectFrom("hrEmployees").select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
    const row = await trx
      .insertInto("hrEmployees")
      .values({ ...values, avatarColor: AVATAR_COLORS[Number(count.n) % AVATAR_COLORS.length] })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, viewer, "insert", "hr_employee", row.id, { new: values });
    return row.id;
  });
}

/** Makes a staff record for every active CRM user who has none yet. Returns how many were added. */
export async function addRecordsForCrmUsers(viewer: HrViewer): Promise<number> {
  need(viewer, "manageEmployees");
  return withActor(viewer, async (trx) => {
    const users = await trx
      .selectFrom("users as u")
      .leftJoin("hrEmployees as e", "e.userId", "u.id")
      .select(["u.id", "u.fullName", "u.email", "u.phone", "u.role"])
      .where("u.isActive", "=", true)
      .where("e.id", "is", null)
      .orderBy("u.fullName")
      .execute();
    let i = Number((await trx.selectFrom("hrEmployees").select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow()).n);
    for (const u of users) {
      // Someone already on file with the same email gets linked rather than added twice.
      const sameEmail = await trx
        .selectFrom("hrEmployees")
        .select("id")
        .where(sql<string>`lower(email)`, "=", u.email.toLowerCase())
        .where("userId", "is", null)
        .executeTakeFirst();
      if (sameEmail) {
        await trx.updateTable("hrEmployees").set({ userId: u.id, updatedAt: new Date() }).where("id", "=", sameEmail.id).execute();
        continue;
      }
      const [first, ...rest] = u.fullName.trim().split(/\s+/);
      await trx
        .insertInto("hrEmployees")
        .values({
          userId: u.id,
          firstName: first || u.email,
          lastName: rest.join(" "),
          email: u.email.toLowerCase(),
          phone: u.phone,
          departmentCode: u.role === "agent" || u.role === "sales_manager" ? "AGENTS" : u.role === "finance" ? "ACCOUNTS" : u.role.startsWith("marketing") ? "MARKETING" : null,
          avatarColor: AVATAR_COLORS[i++ % AVATAR_COLORS.length],
        })
        .execute();
    }
    await audit(trx, viewer, "insert", "hr_employee", null, { new: { fromCrmUsers: users.length } });
    return users.length;
  });
}

// ---- Holidays and events ------------------------------------------------------------------------------------

export async function listHolidays(from: string, to: string) {
  return getDb().selectFrom("hrHolidays").select(["day", "name"]).where("day", ">=", from).where("day", "<=", to).orderBy("day").execute();
}

export const holidaySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "required"),
  name: z.string().trim().min(1, "required").max(120),
});

export async function addHoliday(viewer: HrViewer, raw: z.input<typeof holidaySchema>) {
  need(viewer, "manageEmployees");
  const input = holidaySchema.parse(raw);
  await withActor(viewer, async (trx) => {
    await trx
      .insertInto("hrHolidays")
      .values({ day: input.day, name: input.name, createdBy: viewer.id })
      .onConflict((oc) => oc.column("day").doUpdateSet({ name: input.name }))
      .execute();
    await audit(trx, viewer, "insert", "hr_holiday", null, { new: input });
  });
}

export async function deleteHoliday(viewer: HrViewer, day: string) {
  need(viewer, "manageEmployees");
  await withActor(viewer, async (trx) => {
    const old = await trx.deleteFrom("hrHolidays").where("day", "=", day).returningAll().executeTakeFirst();
    if (old) await audit(trx, viewer, "delete", "hr_holiday", null, { old });
  });
}

export async function listEvents(from: string, to: string) {
  const events = await getDb()
    .selectFrom("hrEvents")
    .select(["id", "name", "startDay", "endDay"])
    .where("endDay", ">=", from)
    .where("startDay", "<=", to)
    .orderBy("startDay")
    .execute();
  if (events.length === 0) return [];
  const people = await getDb()
    .selectFrom("hrEventAttendees as a")
    .innerJoin("hrEmployees as e", "e.id", "a.employeeId")
    .select(["a.eventId", "e.id", "e.firstName", "e.lastName", "e.avatarColor"])
    .where(
      "a.eventId",
      "in",
      events.map((e) => e.id),
    )
    .orderBy("e.firstName")
    .execute();
  return events.map((ev) => ({ ...ev, attendees: people.filter((p) => p.eventId === ev.id) }));
}

export const eventSchema = z
  .object({
    name: z.string().trim().min(1, "required").max(120),
    startDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "required"),
    endDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "required"),
    employeeIds: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.uuid()).min(1, "required").max(500)),
  })
  .refine((e) => e.endDay >= e.startDay, { path: ["endDay"], message: "invalid" });

export async function createEvent(viewer: HrViewer, raw: z.input<typeof eventSchema>) {
  need(viewer, "manageEmployees");
  const input = eventSchema.parse(raw);
  return withActor(viewer, async (trx) => {
    const ev = await trx
      .insertInto("hrEvents")
      .values({ name: input.name, startDay: input.startDay, endDay: input.endDay, createdBy: viewer.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await trx
      .insertInto("hrEventAttendees")
      .values([...new Set(input.employeeIds)].map((employeeId) => ({ eventId: ev.id, employeeId })))
      .execute();
    await audit(trx, viewer, "insert", "hr_event", ev.id, { new: input });
    return ev.id;
  });
}

export async function deleteEvent(viewer: HrViewer, id: string) {
  need(viewer, "manageEmployees");
  await withActor(viewer, async (trx) => {
    const old = await trx.deleteFrom("hrEvents").where("id", "=", id).returningAll().executeTakeFirst();
    if (old) await audit(trx, viewer, "delete", "hr_event", id, { old });
  });
}

// ---- Dashboard ----------------------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");

/** The month's calendar marks and the people list: holidays, events, birthdays and work anniversaries. */
export async function monthHighlights(year: number, month: number) {
  const from = `${year}-${pad(month)}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const to = `${year}-${pad(month)}-${pad(last)}`;
  const [holidays, events, people] = await Promise.all([
    listHolidays(from, to),
    listEvents(from, to),
    getDb()
      .selectFrom("hrEmployees")
      .select(["id", "firstName", "lastName", "dateOfBirth", "hireDate", "avatarColor"])
      .where("status", "!=", "terminated")
      .where((eb) =>
        eb.or([
          eb(sql<number>`extract(month from date_of_birth)`, "=", month),
          eb(sql<number>`extract(month from hire_date)`, "=", month),
        ]),
      )
      .execute(),
  ]);
  const birthdays = people
    .filter((p) => p.dateOfBirth && Number(p.dateOfBirth.slice(5, 7)) === month)
    .map((p) => ({ ...p, day: Number(p.dateOfBirth!.slice(8, 10)) }))
    .sort((a, b) => a.day - b.day);
  const anniversaries = people
    .filter((p) => p.hireDate && Number(p.hireDate.slice(5, 7)) === month && Number(p.hireDate.slice(0, 4)) < year)
    .map((p) => ({ ...p, day: Number(p.hireDate!.slice(8, 10)), years: year - Number(p.hireDate!.slice(0, 4)) }))
    .sort((a, b) => a.day - b.day);
  return { holidays, events, birthdays, anniversaries };
}

export async function staffCounts() {
  const rows = await getDb().selectFrom("hrEmployees").select(["status", "hireDate"]).execute();
  const now = new Date();
  const counts: Record<EmployeeStatus, number> = { active: 0, probation: 0, on_leave: 0, terminated: 0 };
  for (const r of rows) counts[effectiveStatus(r, now)]++;
  return { total: rows.length - counts.terminated, ...counts };
}

// ---- Sign-in accounts ---------------------------------------------------------------------------------------

export async function listAccounts(viewer: HrViewer) {
  need(viewer, "manageAccounts");
  return getDb()
    .selectFrom("users as u")
    .leftJoin("hrEmployees as e", "e.userId", "u.id")
    .select(["u.id", "u.email", "u.fullName", "u.role", "u.isActive", "e.id as employeeId", "e.employeeNo", "e.hrRole"])
    .orderBy("u.isActive", "desc")
    .orderBy("u.fullName")
    .execute();
}

export const staffAccountSchema = z.object({
  employeeId: z.uuid(),
  email: z.string().trim().toLowerCase().pipe(z.email("invalid_email")),
});

/**
 * Gives a staff member a sign-in for the HRIS only (CRM role 'staff'), linked to their record. Someone who already has
 * a CRM user with that email is linked to it instead; CRM roles are changed in the CRM's Admin → Users.
 */
export async function giveStaffAccount(viewer: HrViewer, raw: z.input<typeof staffAccountSchema>) {
  need(viewer, "manageAccounts");
  const input = staffAccountSchema.parse(raw);
  await withActor(viewer, async (trx) => {
    const emp = await trx.selectFrom("hrEmployees").select(["id", "firstName", "lastName", "userId", "phone"]).where("id", "=", input.employeeId).executeTakeFirst();
    if (!emp) throw new DomainError("not_found");
    if (emp.userId) throw new DomainError("duplicate");
    let user = await trx.selectFrom("users").select(["id"]).where("email", "=", input.email).executeTakeFirst();
    if (user) {
      const linked = await trx.selectFrom("hrEmployees").select("id").where("userId", "=", user.id).executeTakeFirst();
      if (linked) throw new DomainError("duplicate");
    } else {
      user = await trx
        .insertInto("users")
        .values({ email: input.email, fullName: `${emp.firstName} ${emp.lastName}`.trim(), role: "staff", phone: emp.phone })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, viewer, "insert", "user", user.id, { new: { email: input.email, role: "staff" } });
    }
    await trx.updateTable("hrEmployees").set({ userId: user.id, email: input.email, updatedAt: new Date() }).where("id", "=", emp.id).execute();
    await audit(trx, viewer, "update", "hr_employee", emp.id, { new: { userId: user.id } });
  });
}

/** Turns an HRIS-only sign-in off or on again. CRM users are managed in the CRM. */
export async function setStaffAccountActive(viewer: HrViewer, userId: string, active: boolean) {
  need(viewer, "manageAccounts");
  if (userId === viewer.id) throw new DomainError("forbidden");
  await withActor(viewer, async (trx) => {
    const u = await trx.selectFrom("users").select(["id", "role"]).where("id", "=", userId).executeTakeFirst();
    if (!u) throw new DomainError("not_found");
    if (u.role !== "staff") throw new DomainError("forbidden");
    await trx
      .updateTable("users")
      .set({ isActive: active, deactivatedAt: active ? null : new Date() })
      .where("id", "=", userId)
      .execute();
    await audit(trx, viewer, "update", "user", userId, { new: { isActive: active } });
  });
}

// ---- One-time pass from the CRM to the HRIS -----------------------------------------------------------------

const SSO_SECONDS = 60;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A pass for a signed-in CRM user, good once and for a minute. Only its hash is stored. */
export async function issueSsoToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const db = getDb();
  await db.deleteFrom("hrSsoTokens").where("expiresAt", "<", new Date()).execute();
  await db
    .insertInto("hrSsoTokens")
    .values({ tokenHash: hash(token), userId, expiresAt: new Date(Date.now() + SSO_SECONDS * 1000) })
    .execute();
  return token;
}

/** Uses up a pass; the active user it was for, or undefined. */
export async function redeemSsoToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return undefined;
  const db = getDb();
  const row = await db.deleteFrom("hrSsoTokens").where("tokenHash", "=", hash(token)).returning(["userId", "expiresAt"]).executeTakeFirst();
  if (!row || new Date(row.expiresAt).getTime() < Date.now()) return undefined;
  return db
    .selectFrom("users")
    .select(["id", "email", "fullName"])
    .where("id", "=", row.userId)
    .where("isActive", "=", true)
    .executeTakeFirst();
}
