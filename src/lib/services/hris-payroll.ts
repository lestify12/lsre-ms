import "server-only";
import { sql } from "kysely";
import { z } from "zod";
import { audit, getDb, withActor } from "../db";
import { DomainError } from "../errors";
import type { HrViewer } from "../hris/access";
import { lineTotals, payslip, round2, type Fine, type PayLine } from "../hris/payroll";
import { hrCan } from "../hris/rules";
import { buildDays, dubaiNow, monthRange, people } from "./hris-attendance";

/**
 * HRIS payroll. Until a month is closed its register is worked out live (rules in src/lib/hris/payroll.ts);
 * closing it saves every payslip as it stands, and staff then see theirs.
 */

function need(viewer: HrViewer, permission: Parameters<typeof hrCan>[1]) {
  if (!hrCan(viewer, permission)) throw new DomainError("forbidden");
}

const num = (v: string | number | null | undefined) => Number(v ?? 0);

/** Who is paid: not leavers, not directors, "in payroll", hired by the month's end. */
function scope(to: string) {
  return people()
    .select(["e.employeeNo", "e.jobTitle", "e.baseSalary", "e.housingAllowance", "e.otherAllowance"])
    .where("e.status", "!=", "terminated")
    .where("e.inPayroll", "=", true)
    .where("e.hrRole", "!=", "director")
    .where((eb) => eb.or([eb("e.hireDate", "is", null), eb("e.hireDate", "<=", to)]))
    .orderBy("e.firstName")
    .orderBy("e.lastName");
}

export type PayRow = {
  employeeId: string;
  employeeNo: string;
  name: string;
  firstName: string;
  lastName: string;
  avatarColor: string | null;
  jobTitle: string | null;
  department: string | null;
  earnings: PayLine[];
  deductions: PayLine[];
  gross: number;
  totalDeductions: number;
  net: number;
  fines: Fine[];
  dayRate: number | null;
};

async function live(year: number, month: number, employeeId?: string): Promise<PayRow[]> {
  const { from, to } = monthRange(year, month);
  let q = scope(to);
  if (employeeId) q = q.where("e.id", "=", employeeId);
  const persons = await q.execute();
  if (!persons.length) return [];
  const [days, adjustments] = await Promise.all([
    buildDays(persons, from, to),
    getDb()
      .selectFrom("hrPayrollAdjustments")
      .select(["employeeId", "kind", "label", "amount"])
      .where("month", "=", from)
      .where(
        "employeeId",
        "in",
        persons.map((p) => p.id),
      )
      .orderBy("createdAt")
      .execute(),
  ]);
  return persons.map((p) => {
    const slip = payslip({
      basic: num(p.baseSalary),
      housing: num(p.housingAllowance),
      other: num(p.otherAllowance),
      hireDate: p.hireDate,
      from,
      to,
      days: days.get(p.id) ?? [],
      adjustments: adjustments.filter((a) => a.employeeId === p.id).map((a) => ({ kind: a.kind as "earning" | "deduction", label: a.label, amount: num(a.amount) })),
    });
    return {
      employeeId: p.id,
      employeeNo: p.employeeNo,
      name: `${p.firstName} ${p.lastName}`.trim(),
      firstName: p.firstName,
      lastName: p.lastName,
      avatarColor: p.avatarColor,
      jobTitle: p.jobTitle,
      department: p.departmentName,
      ...slip,
    };
  });
}

async function saved(year: number, month: number, employeeId?: string): Promise<PayRow[]> {
  const { from } = monthRange(year, month);
  let q = getDb()
    .selectFrom("hrPayslips as s")
    .leftJoin("hrEmployees as e", "e.id", "s.employeeId")
    .select(["s.employeeId", "s.employeeNo", "s.name", "s.jobTitle", "s.department", "s.earnings", "s.deductions", "s.gross", "s.totalDeductions", "s.net", "e.firstName", "e.lastName", "e.avatarColor"])
    .where("s.month", "=", from)
    .orderBy("s.name");
  if (employeeId) q = q.where("s.employeeId", "=", employeeId);
  const rows = await q.execute();
  return rows.map((r) => ({
    employeeId: r.employeeId,
    employeeNo: r.employeeNo,
    name: r.name,
    firstName: r.firstName ?? r.name,
    lastName: r.lastName ?? "",
    avatarColor: r.avatarColor,
    jobTitle: r.jobTitle,
    department: r.department,
    earnings: r.earnings as PayLine[],
    deductions: r.deductions as PayLine[],
    gross: num(r.gross),
    totalDeductions: num(r.totalDeductions),
    net: num(r.net),
    fines: [],
    dayRate: null,
  }));
}

async function runFor(from: string) {
  return getDb()
    .selectFrom("hrPayrollRuns as r")
    .leftJoin("users as u", "u.id", "r.closedBy")
    .select(["r.month", "r.closedAt", "r.employees", "r.gross", "r.deductions", "r.net", "u.fullName as closedByName"])
    .where("r.month", "=", from)
    .executeTakeFirst();
}

/** The month's register: saved payslips once closed, live figures before. */
export async function payrollMonth(viewer: HrViewer, year: number, month: number, q?: string) {
  need(viewer, "seePayroll");
  const { from } = monthRange(year, month);
  const run = await runFor(from);
  let rows = run ? await saved(year, month) : await live(year, month);
  const term = q?.trim().toLowerCase();
  if (term) rows = rows.filter((r) => r.name.toLowerCase().includes(term) || r.employeeNo.toLowerCase().includes(term));
  const totals = {
    employees: rows.length,
    gross: round2(rows.reduce((s, r) => s + r.gross, 0)),
    deductions: round2(rows.reduce((s, r) => s + r.totalDeductions, 0)),
    net: round2(rows.reduce((s, r) => s + r.net, 0)),
  };
  return { run: run ?? null, rows: rows.map((r) => ({ ...r, ...lineTotals(r.earnings) })), totals, started: from <= dubaiNow().day };
}

/**
 * One payslip. Payroll staff see any month (live while open); everyone sees their own once the month is closed.
 * Returns null when there's nothing to show.
 */
export async function getPayslip(viewer: HrViewer, year: number, month: number, employeeId: string) {
  const payroll = hrCan(viewer, "seePayroll");
  if (!payroll && viewer.employeeId !== employeeId) throw new DomainError("forbidden");
  const { from } = monthRange(year, month);
  const run = await runFor(from);
  if (!run && !payroll) return null;
  const [row] = run ? await saved(year, month, employeeId) : await live(year, month, employeeId);
  if (!row) return null;
  const adjustments =
    !run && payroll
      ? await getDb().selectFrom("hrPayrollAdjustments").select(["id", "kind", "label", "amount"]).where("month", "=", from).where("employeeId", "=", employeeId).orderBy("createdAt").execute()
      : [];
  return { run: run ?? null, row, adjustments };
}

/** The signed-in person's payslips (closed months only). */
export async function myPayslips(viewer: HrViewer) {
  if (!viewer.employeeId) return [];
  return getDb()
    .selectFrom("hrPayslips")
    .select(["month", "gross", "totalDeductions", "net"])
    .where("employeeId", "=", viewer.employeeId)
    .orderBy("month", "desc")
    .execute();
}

// ---- HR's extra lines ----------------------------------------------------------------------------------------

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const adjustmentSchema = z.object({
  employeeId: z.uuid(),
  month: z.string().regex(MONTH, "invalid"),
  kind: z.enum(["earning", "deduction"]),
  label: z.string().trim().min(1, "required").max(80),
  amount: z.coerce.number().positive("invalid").max(10_000_000),
});

async function assertOpen(from: string) {
  if (await runFor(from)) throw new DomainError("payroll_closed");
}

export async function addAdjustment(viewer: HrViewer, input: z.output<typeof adjustmentSchema>) {
  need(viewer, "seePayroll");
  const from = `${input.month}-01`;
  await assertOpen(from);
  const emp = await getDb().selectFrom("hrEmployees").select("id").where("id", "=", input.employeeId).executeTakeFirst();
  if (!emp) throw new DomainError("not_found");
  await withActor(viewer, async (trx) => {
    const row = await trx
      .insertInto("hrPayrollAdjustments")
      .values({ employeeId: input.employeeId, month: from, kind: input.kind, label: input.label, amount: String(input.amount), createdBy: viewer.id })
      .returning("id")
      .executeTakeFirstOrThrow();
    await audit(trx, viewer, "insert", "hr_payroll_adjustment", row.id, { new: input });
  });
}

export async function deleteAdjustment(viewer: HrViewer, id: string) {
  need(viewer, "seePayroll");
  const row = await getDb().selectFrom("hrPayrollAdjustments").selectAll().where("id", "=", id).executeTakeFirst();
  if (!row) throw new DomainError("not_found");
  await assertOpen(row.month);
  await withActor(viewer, async (trx) => {
    await trx.deleteFrom("hrPayrollAdjustments").where("id", "=", id).execute();
    await audit(trx, viewer, "delete", "hr_payroll_adjustment", id, { old: row });
  });
}

// ---- Closing a month ----------------------------------------------------------------------------------------

/** Saves every payslip as it stands; staff then see theirs. */
export async function closeMonth(viewer: HrViewer, year: number, month: number) {
  need(viewer, "seePayroll");
  const { from } = monthRange(year, month);
  if (from > dubaiNow().day) throw new DomainError("payroll_not_started");
  await assertOpen(from);
  const rows = await live(year, month);
  const totals = {
    gross: round2(rows.reduce((s, r) => s + r.gross, 0)),
    deductions: round2(rows.reduce((s, r) => s + r.totalDeductions, 0)),
    net: round2(rows.reduce((s, r) => s + r.net, 0)),
  };
  await withActor(viewer, async (trx) => {
    // One month closes once: a second click at the same moment waits here and then finds it closed.
    await sql`select pg_advisory_xact_lock(hashtext(${`hr_payroll:${from}`}))`.execute(trx);
    if (await trx.selectFrom("hrPayrollRuns").select("month").where("month", "=", from).executeTakeFirst()) throw new DomainError("payroll_closed");
    await trx
      .insertInto("hrPayrollRuns")
      .values({ month: from, employees: rows.length, gross: String(totals.gross), deductions: String(totals.deductions), net: String(totals.net), closedBy: viewer.id })
      .execute();
    if (rows.length) {
      await trx
        .insertInto("hrPayslips")
        .values(
          rows.map((r) => ({
            month: from,
            employeeId: r.employeeId,
            employeeNo: r.employeeNo,
            name: r.name,
            jobTitle: r.jobTitle,
            department: r.department,
            earnings: JSON.stringify(r.earnings),
            deductions: JSON.stringify(r.deductions),
            gross: String(r.gross),
            totalDeductions: String(r.totalDeductions),
            net: String(r.net),
          })),
        )
        .execute();
    }
    await audit(trx, viewer, "insert", "hr_payroll_run", null, { new: { month: from, employees: rows.length, ...totals } });
  });
  return totals;
}

/** Deletes the month's saved payslips so it's worked out live again. */
export async function reopenMonth(viewer: HrViewer, year: number, month: number) {
  need(viewer, "seePayroll");
  const { from } = monthRange(year, month);
  const run = await getDb().selectFrom("hrPayrollRuns").selectAll().where("month", "=", from).executeTakeFirst();
  if (!run) throw new DomainError("not_found");
  await withActor(viewer, async (trx) => {
    await trx.deleteFrom("hrPayrollRuns").where("month", "=", from).execute();
    await audit(trx, viewer, "delete", "hr_payroll_run", null, { old: run });
  });
}

// ---- Export -------------------------------------------------------------------------------------------------

const cell = (v: string | number | null | undefined) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function payrollCsv(viewer: HrViewer, year: number, month: number) {
  const { rows, totals } = await payrollMonth(viewer, year, month);
  const head = ["Employee No", "Name", "Department", "Basic", "Allowances", "Extra", "Gross", "Deductions", "Net"];
  const lines = rows.map((r) => [r.employeeNo, r.name, r.department, r.basic, r.allowances, r.extra, r.gross, r.totalDeductions, r.net].map(cell).join(","));
  lines.push(["", "TOTAL", "", "", "", "", totals.gross, totals.deductions, totals.net].map(cell).join(","));
  return [head.join(","), ...lines].join("\r\n") + "\r\n";
}
