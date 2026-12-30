import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import type { HrViewer } from "@/lib/hris/access";
import type { HrRole } from "@/lib/hris/rules";
import { employeeSchema, saveEmployee } from "@/lib/services/hris";
import {
  cancelLeave,
  decideLeave,
  deleteLeave,
  employeeBalances,
  leaveSummary,
  listLeaveRequests,
  recordLeave,
  setOpeningUsed,
  submitLeave,
  updateRecordedLeave,
  whoIsOff,
} from "@/lib/services/hris-leave";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

async function viewer(email: string, hrRole: HrRole, employeeId: string | null = null): Promise<HrViewer> {
  const u = await userByEmail(email);
  return { ...u, hrRole, employeeId, firstName: u.fullName.split(" ")[0], avatarColor: "#1f3a5f" };
}

let staffId = "";
let hrId = "";
let staff: HrViewer;
let hr: HrViewer;
const YEAR = 2031;
const req = (typeCode: string, startDate: string, endDate: string) => ({ typeCode, startDate, endDate, reason: null });

beforeAll(async () => {
  const admin = await viewer("admin@lsre.example", "it_head");
  staffId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Leave", lastName: "Tester", hireDate: "2028-01-10" }));
  hrId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Hr", lastName: "Person", hireDate: "2020-01-01", hrRole: "hr" }));
  const alex = await userByEmail("agent.alex@lsre.example");
  const layla = await userByEmail("compliance@lsre.example");
  await db.updateTable("hrEmployees").set({ userId: alex.id }).where("id", "=", staffId).execute();
  await db.updateTable("hrEmployees").set({ userId: layla.id }).where("id", "=", hrId).execute();
  staff = await viewer("agent.alex@lsre.example", "employee", staffId);
  hr = await viewer("compliance@lsre.example", "hr", hrId);
  await db.insertInto("hrHolidays").values({ day: `${YEAR}-03-20`, name: "Test holiday leave" }).onConflict((oc) => oc.doNothing()).execute();
});

afterAll(async () => {
  await db.deleteFrom("hrEmployees").where("id", "in", [staffId, hrId]).execute();
  await db.deleteFrom("hrHolidays").where("name", "=", "Test holiday leave").execute();
});

describe("HRIS leave", () => {
  it("lets staff ask within their balance, and HR decide", async () => {
    // Hired Jan 2028: by 2031 three years in, so Annual and Biennial share 30 days.
    // Mon 17 – Sat 22 March 2031 with the 20th a holiday: 5 working days.
    const id = await submitLeave(staff, req("ANNUAL", `${YEAR}-03-17`, `${YEAR}-03-22`));
    let r = await db.selectFrom("hrLeaveRequests").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
    expect(Number(r.days)).toBe(5);
    expect(r.status).toBe("pending");

    expect(await errorCode(submitLeave(staff, req("SICK", `${YEAR}-03-18`, `${YEAR}-03-18`)))).toBe("leave_overlap");
    expect(await errorCode(submitLeave(staff, req("ANNUAL", `${YEAR}-03-24`, `${YEAR}-03-24`)))).toBeNull();
    expect(await errorCode(submitLeave(staff, req("ANNUAL", `${YEAR}-03-31`, `${YEAR}-03-31`)))).toBeNull();
    // Pending days count: 5 + 1 + 1 waiting of 30.
    const bal = await employeeBalances(db, staffId, "2028-01-10", YEAR, undefined, new Date(`${YEAR}-03-01T00:00:00Z`));
    expect(bal.find((b) => b.code === "BIENNIAL")?.available).toBe(23);
    expect(await errorCode(submitLeave(staff, req("BIENNIAL", `${YEAR}-05-01`, `${YEAR}-06-10`)))).toBe("leave_no_balance");
    expect(await errorCode(submitLeave(staff, req("ANNUAL", `${YEAR}-03-17`, `${YEAR}-03-17`)))).toBe("leave_overlap");
    // A Sunday alone has no working days.
    expect(await errorCode(submitLeave(staff, req("UNPAID", `${YEAR}-03-09`, `${YEAR}-03-09`)))).toBe("leave_no_working_days");

    // Staff can't decide; HR can't decide their own.
    expect(await errorCode(decideLeave(staff, id, "approved", null))).toBe("forbidden");
    const director = await viewer("ceo@lsre.example", "director");
    expect(await errorCode(decideLeave(director, id, "approved", null))).toBe("forbidden");
    await decideLeave(hr, id, "approved", "Enjoy");
    r = await db.selectFrom("hrLeaveRequests").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
    expect(r.status).toBe("approved");
    expect(await errorCode(decideLeave(hr, id, "rejected", null))).toBe("leave_not_pending");
    expect(await errorCode(cancelLeave(staff, id))).toBe("leave_not_pending");

    const ownId = await submitLeave(hr, req("ANNUAL", `${YEAR}-04-07`, `${YEAR}-04-07`));
    expect(await errorCode(decideLeave(hr, ownId, "approved", null))).toBe("approval_not_self");

    const off = await whoIsOff(`${YEAR}-03-17`, `${YEAR}-03-17`);
    expect(off.map((o) => o.employeeId)).toContain(staffId);
    const list = await listLeaveRequests(hr, { status: "pending" });
    expect(list.every((x) => x.status === "pending")).toBe(true);
    expect(await errorCode(listLeaveRequests(staff))).toBe("forbidden");
  });

  it("cancels, rejects, marks unpaid and gives the days back", async () => {
    const before = (await employeeBalances(db, staffId, "2028-01-10", YEAR, undefined, new Date(`${YEAR}-03-01T00:00:00Z`))).find((b) => b.code === "ANNUAL")!.available!;
    const a = await submitLeave(staff, req("ANNUAL", `${YEAR}-05-05`, `${YEAR}-05-06`));
    expect((await employeeBalances(db, staffId, "2028-01-10", YEAR, undefined, new Date(`${YEAR}-03-01T00:00:00Z`))).find((b) => b.code === "ANNUAL")!.available).toBe(before - 2);
    await cancelLeave(staff, a);
    const other = await viewer("agent.ivan@lsre.example", "employee", hrId);
    const b = await submitLeave(staff, req("ANNUAL", `${YEAR}-05-12`, `${YEAR}-05-12`));
    expect(await errorCode(cancelLeave(other, b))).toBe("not_found");
    await decideLeave(hr, b, "unpaid", null);
    const c = await submitLeave(staff, req("ANNUAL", `${YEAR}-05-19`, `${YEAR}-05-19`));
    await decideLeave(hr, c, "rejected", "Busy week");
    expect((await employeeBalances(db, staffId, "2028-01-10", YEAR, undefined, new Date(`${YEAR}-03-01T00:00:00Z`))).find((x) => x.code === "ANNUAL")!.available).toBe(before);
    expect(await errorCode(deleteLeave(staff, b))).toBe("forbidden");
    await deleteLeave(hr, c);
    expect(await db.selectFrom("hrLeaveRequests").select("id").where("id", "=", c).executeTakeFirst()).toBeUndefined();
  });

  it("lets HR record and change agreed leave, and set days taken before the HRIS", async () => {
    const id = await recordLeave(hr, { employeeId: staffId, ...req("SICK", `${YEAR}-06-02`, `${YEAR}-06-03`) });
    let r = await db.selectFrom("hrLeaveRequests").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
    expect(r.status).toBe("approved");
    expect(r.recordedByHr).toBe(true);
    await updateRecordedLeave(hr, id, req("SICK", `${YEAR}-06-02`, `${YEAR}-06-05`));
    r = await db.selectFrom("hrLeaveRequests").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
    expect(Number(r.days)).toBe(4);
    expect(await errorCode(recordLeave(staff, { employeeId: staffId, ...req("SICK", `${YEAR}-06-09`, `${YEAR}-06-09`) }))).toBe("forbidden");

    await setOpeningUsed(hr, { employeeId: staffId, typeCode: "SICK", year: YEAR, used: 11 });
    const sick = (await leaveSummary(staffId, YEAR)).balances.find((b) => b.code === "SICK")!;
    expect(sick.used).toBe(15);
    expect(await errorCode(recordLeave(hr, { employeeId: staffId, ...req("SICK", `${YEAR}-06-09`, `${YEAR}-06-09`) }))).toBe("leave_no_balance");
  });

  it("asks for a staff record first", async () => {
    const noRecord = await viewer("agent.noura@lsre.example", "employee", null);
    expect(await errorCode(submitLeave(noRecord, req("UNPAID", `${YEAR}-07-01`, `${YEAR}-07-01`)))).toBe("leave_no_record");
  });
});
