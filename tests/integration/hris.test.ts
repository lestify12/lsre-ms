import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import type { HrViewer } from "@/lib/hris/access";
import type { HrRole } from "@/lib/hris/rules";
import {
  addHoliday,
  addRecordsForCrmUsers,
  createEvent,
  employeeSchema,
  getEmployeeProfile,
  giveStaffAccount,
  issueSsoToken,
  listEmployees,
  monthHighlights,
  redeemSsoToken,
  saveEmployee,
  setStaffAccountActive,
} from "@/lib/services/hris";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

async function viewer(email: string, hrRole: HrRole, employeeId: string | null = null): Promise<HrViewer> {
  const u = await userByEmail(email);
  return { ...u, hrRole, employeeId, firstName: u.fullName.split(" ")[0], avatarColor: "#2563eb" };
}

const made: string[] = [];
const staffEmail = "hris.staff.test@lsre.example";

afterAll(async () => {
  await db.deleteFrom("hrHolidays").where("name", "like", "Test holiday%").execute();
  await db.deleteFrom("hrEvents").where("name", "like", "Test event%").execute();
  if (made.length) await db.deleteFrom("hrEmployees").where("id", "in", made).execute();
  await db.deleteFrom("hrEmployees").where("userId", "is not", null).execute();
  await db.deleteFrom("users").where("email", "=", staffEmail).execute();
});

describe("HRIS core", () => {
  it("keeps staff records to HR and management, and pay to payroll roles and the person", async () => {
    const it_ = await viewer("admin@lsre.example", "it_head");
    const id = await saveEmployee(it_, null, employeeSchema.parse({ firstName: "Test", lastName: "Person", email: "test.person@example.test", baseSalary: "9,000", housingAllowance: "2000", inPayroll: "on", hireDate: "2026-11-01" }));
    made.push(id);
    const row = await db.selectFrom("hrEmployees").select(["employeeNo", "baseSalary", "inPayroll"]).where("id", "=", id).executeTakeFirstOrThrow();
    expect(row.employeeNo).toMatch(/^EMP-\d{5}$/);
    expect(Number(row.baseSalary)).toBe(9000);
    expect(row.inPayroll).toBe(true);

    const finance = await viewer("finance@lsre.example", "finance");
    expect((await listEmployees(finance)).some((e) => e.id === id)).toBe(true);
    expect((await getEmployeeProfile(finance, id)).baseSalary).toBeNull();
    expect(await errorCode(saveEmployee(finance, id, employeeSchema.parse({ firstName: "X" })))).toBe("forbidden");

    const alex = await viewer("agent.alex@lsre.example", "employee");
    expect(await errorCode(listEmployees(alex))).toBe("forbidden");
    expect(await errorCode(getEmployeeProfile(alex, id))).toBe("forbidden");
    // Their own record, pay included.
    const self = await viewer("agent.alex@lsre.example", "employee", id);
    expect((await getEmployeeProfile(self, id)).baseSalary).not.toBeNull();

    // HR edits records but can't hand out HRIS roles; directors can.
    const hr = await viewer("compliance@lsre.example", "hr");
    expect(await errorCode(saveEmployee(hr, id, employeeSchema.parse({ firstName: "Test", hrRole: "director" })))).toBe("forbidden");
    await saveEmployee(hr, id, employeeSchema.parse({ firstName: "Test", lastName: "Person", hireDate: "2026-11-01" }));
    const director = await viewer("ceo@lsre.example", "director");
    await saveEmployee(director, id, employeeSchema.parse({ firstName: "Test", lastName: "Person", hrRole: "hr", hireDate: "2026-11-01" }));
    expect((await db.selectFrom("hrEmployees").select("hrRole").where("id", "=", id).executeTakeFirstOrThrow()).hrRole).toBe("hr");
    expect((await listEmployees(it_, { status: "probation" })).some((e) => e.id === id)).toBe(true);
  });

  it("makes records for CRM users, gives HRIS-only sign-ins, and turns them off", async () => {
    const admin = await viewer("admin@lsre.example", "it_head");
    const added = await addRecordsForCrmUsers(admin);
    expect(added).toBeGreaterThan(0);
    expect(await addRecordsForCrmUsers(admin)).toBe(0);
    const alex = await userByEmail("agent.alex@lsre.example");
    expect((await db.selectFrom("hrEmployees").select("departmentCode").where("userId", "=", alex.id).executeTakeFirstOrThrow()).departmentCode).toBe("AGENTS");

    const id = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Office", lastName: "Helper" }));
    made.push(id);
    const hr = await viewer("compliance@lsre.example", "hr");
    expect(await errorCode(giveStaffAccount(hr, { employeeId: id, email: staffEmail }))).toBe("forbidden");
    await giveStaffAccount(admin, { employeeId: id, email: staffEmail });
    const user = await db.selectFrom("users").select(["id", "role"]).where("email", "=", staffEmail).executeTakeFirstOrThrow();
    expect(user.role).toBe("staff");
    expect(await errorCode(giveStaffAccount(admin, { employeeId: id, email: staffEmail }))).toBe("duplicate");
    // CRM users are managed in the CRM, not here.
    expect(await errorCode(setStaffAccountActive(admin, alex.id, false))).toBe("forbidden");
    await setStaffAccountActive(admin, user.id, false);
    expect((await db.selectFrom("users").select("isActive").where("id", "=", user.id).executeTakeFirstOrThrow()).isActive).toBe(false);
  });

  it("shows holidays, events and birthdays on the month", async () => {
    const admin = await viewer("admin@lsre.example", "it_head");
    await addHoliday(admin, { day: "2031-03-20", name: "Test holiday" });
    const id = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Birthday", dateOfBirth: "1990-03-05", hireDate: "2028-03-10" }));
    made.push(id);
    await createEvent(admin, { name: "Test event", startDay: "2031-03-01", endDay: "2031-03-02", employeeIds: [id] });
    const m = await monthHighlights(2031, 3);
    expect(m.holidays.map((h) => h.name)).toContain("Test holiday");
    expect(m.events.find((e) => e.name === "Test event")?.attendees).toHaveLength(1);
    expect(m.birthdays.find((b) => b.id === id)?.day).toBe(5);
    expect(m.anniversaries.find((a) => a.id === id)?.years).toBe(3);
    const staff = await viewer("agent.alex@lsre.example", "employee");
    expect(await errorCode(addHoliday(staff, { day: "2031-03-21", name: "Test holiday 2" }))).toBe("forbidden");
  });

  it("signs a CRM user in to the HRIS with a pass that works once", async () => {
    const alex = await userByEmail("agent.alex@lsre.example");
    const token = await issueSsoToken(alex.id);
    expect((await redeemSsoToken(token))?.id).toBe(alex.id);
    expect(await redeemSsoToken(token)).toBeUndefined();
    expect(await redeemSsoToken("not-a-real-pass-but-long-enough")).toBeUndefined();
    const old = await issueSsoToken(alex.id);
    await db.updateTable("hrSsoTokens").set({ expiresAt: new Date(Date.now() - 1000) }).execute();
    expect(await redeemSsoToken(old)).toBeUndefined();
  });
});
