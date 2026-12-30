import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import type { HrViewer } from "@/lib/hris/access";
import type { HrRole } from "@/lib/hris/rules";
import { employeeSchema, saveEmployee } from "@/lib/services/hris";
import { saveAttendanceEdit } from "@/lib/services/hris-attendance";
import { addAdjustment, closeMonth, deleteAdjustment, getPayslip, myPayslips, payrollCsv, payrollMonth, reopenMonth } from "@/lib/services/hris-payroll";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();
const Y = 2026;
const M = 10; // October 2026 (in the past; no punches in it, so days are "no data" unless corrected)

async function viewer(email: string, hrRole: HrRole, employeeId: string | null = null): Promise<HrViewer> {
  const u = await userByEmail(email);
  return { ...u, hrRole, employeeId, firstName: u.fullName.split(" ")[0], avatarColor: "#1f3a5f" };
}

let admin: HrViewer;
let hr: HrViewer;
let empId = "";
let dirId = "";

beforeAll(async () => {
  admin = await viewer("admin@lsre.example", "it_head");
  hr = await viewer("compliance@lsre.example", "hr");
  empId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Pay", lastName: "Tester", hireDate: "2025-01-01", baseSalary: "5200", housingAllowance: "1000", inPayroll: "on" }));
  dirId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Boss", lastName: "Tester", hireDate: "2025-01-01", baseSalary: "50000", hrRole: "director", inPayroll: "on" }));
});

afterAll(async () => {
  await db.deleteFrom("hrPayrollRuns").where("month", "=", `${Y}-10-01`).execute();
  await db.deleteFrom("hrEmployees").where("id", "in", [empId, dirId]).execute();
});

describe("HRIS payroll", () => {
  it("works out the month live, with corrections, fines and extra lines", async () => {
    const staff = await viewer("agent.alex@lsre.example", "employee", empId);
    expect(await errorCode(payrollMonth(staff, Y, M))).toBe("forbidden");

    // HR marks a late day and an absence for October.
    await saveAttendanceEdit(hr, { employeeId: empId, day: "2026-10-05", status: "present", timeIn: "09:40", timeOut: "19:00", note: null });
    await saveAttendanceEdit(hr, { employeeId: empId, day: "2026-10-06", status: "absent", timeIn: null, timeOut: null, note: null });
    await addAdjustment(hr, { employeeId: empId, month: "2026-10", kind: "earning", label: "Commission", amount: 1500 });
    await addAdjustment(hr, { employeeId: empId, month: "2026-10", kind: "deduction", label: "Typo", amount: 10 });
    const typo = await db.selectFrom("hrPayrollAdjustments").select("id").where("label", "=", "Typo").executeTakeFirstOrThrow();
    await deleteAdjustment(hr, typo.id);

    const { run, rows } = await payrollMonth(hr, Y, M, "Tester");
    expect(run).toBeNull();
    expect(rows.map((r) => r.employeeId)).toEqual([empId]); // directors aren't in payroll
    const me = rows[0];
    expect(me).toMatchObject({ basic: 5200, allowances: 1000, extra: 1500, gross: 7700, totalDeductions: 250, net: 7450 });

    // Staff don't see a month that isn't closed.
    expect(await getPayslip(staff, Y, M, empId)).toBeNull();
    expect(await errorCode(getPayslip(staff, Y, M, dirId))).toBe("forbidden");
  });

  it("closes a month: payslips are saved, staff see theirs, and it's locked until reopened", async () => {
    const staff = await viewer("agent.alex@lsre.example", "employee", empId);
    expect(await errorCode(closeMonth(hr, 2099, 1))).toBe("payroll_not_started");
    await closeMonth(hr, Y, M);
    expect(await errorCode(closeMonth(hr, Y, M))).toBe("payroll_closed");
    expect(await errorCode(addAdjustment(hr, { employeeId: empId, month: "2026-10", kind: "earning", label: "Late bonus", amount: 5 }))).toBe("payroll_closed");

    // A later salary change doesn't touch the closed month.
    await db.updateTable("hrEmployees").set({ baseSalary: "9999" }).where("id", "=", empId).execute();
    const closed = await payrollMonth(hr, Y, M, "Tester");
    expect(closed.run).not.toBeNull();
    expect(closed.rows[0]).toMatchObject({ net: 7450, basic: 5200 });

    const mine = await getPayslip(staff, Y, M, empId);
    expect(mine?.row.net).toBe(7450);
    expect((await myPayslips(staff)).map((s) => s.month)).toEqual(["2026-10-01"]);
    expect(await payrollCsv(hr, Y, M)).toContain("Pay Tester");

    await reopenMonth(hr, Y, M);
    expect((await payrollMonth(hr, Y, M, "Tester")).rows[0].basic).toBe(9999);
    expect(await myPayslips(staff)).toEqual([]);
  });
});
