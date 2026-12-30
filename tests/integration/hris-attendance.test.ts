import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/hris/punches/route";
import { getDb } from "@/lib/db";
import type { HrViewer } from "@/lib/hris/access";
import type { HrRole } from "@/lib/hris/rules";
import { employeeSchema, saveEmployee } from "@/lib/services/hris";
import {
  attendanceCsv,
  createDevice,
  deleteAttendanceEdit,
  employeeMonth,
  linkDeviceUser,
  revokeDevice,
  saveAttendanceEdit,
  teamMonth,
  unlinkedDeviceUsers,
} from "@/lib/services/hris-attendance";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

async function viewer(email: string, hrRole: HrRole, employeeId: string | null = null): Promise<HrViewer> {
  const u = await userByEmail(email);
  return { ...u, hrRole, employeeId, firstName: u.fullName.split(" ")[0], avatarColor: "#1f3a5f" };
}

const post = (body: unknown, key?: string) =>
  POST(new Request("http://hris.test/api/hris/punches", { method: "POST", headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) }));

let admin: HrViewer;
let empId = "";
let agentId = "";

beforeAll(async () => {
  admin = await viewer("admin@lsre.example", "it_head");
  empId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Punch", lastName: "Tester", hireDate: "2026-01-01" }));
  agentId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Agent", lastName: "Tester", hireDate: "2026-01-01", departmentCode: "AGENTS" }));
});

afterAll(async () => {
  await db.deleteFrom("hrEmployees").where("id", "in", [empId, agentId]).execute();
  await db.deleteFrom("hrPunches").where("deviceUserId", "in", ["9001", "9002", "9003"]).execute();
  await db.deleteFrom("hrDeviceUsers").where("deviceUserId", "in", ["9001", "9002", "9003"]).execute();
  await db.deleteFrom("hrDevices").execute();
});

describe("HRIS attendance", () => {
  it("takes punches only with a live machine key, and skips repeats", async () => {
    const hr = await viewer("compliance@lsre.example", "hr");
    expect(await errorCode(createDevice(hr, { name: "Main" }))).toBe("forbidden");
    const key = await createDevice(admin, { name: "Main entrance" });
    expect(key).toMatch(/^lsrezk_/);

    expect((await post({ punches: [] })).status).toBe(401);
    expect((await post({ punches: [] }, "lsrezk_wrongwrongwrongwrongwrongwrong")).status).toBe(401);
    expect((await post({ punches: "nope" }, key)).status).toBe(400);

    const body = {
      serial: "ZK-TEST",
      users: [{ id: 9001, name: "Punch Tester" }, { id: "9002", name: "Agent Tester" }, { id: "9003", name: "Visitor" }],
      punches: [
        { id: "9001", at: "2026-11-02 09:40:00" },
        { id: "9001", at: "2026-11-02 19:02:10" },
        { id: "9001", at: "2026-11-03 09:05:00" },
        { id: "9002", at: "2026-11-02 10:10:00" },
        { id: "9001", at: "2099-01-01 09:00:00" },
      ],
    };
    const first = await post(body, key);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ ok: true, received: 4, inserted: 4 });
    expect(await (await post(body, key)).json()).toMatchObject({ inserted: 0 });
    const dev = await db.selectFrom("hrDevices").select(["serial", "lastSyncAt"]).executeTakeFirstOrThrow();
    expect(dev.serial).toBe("ZK-TEST");
    expect(dev.lastSyncAt).not.toBeNull();

    // People on the machine wait to be linked to staff records.
    expect((await unlinkedDeviceUsers()).map((u) => u.deviceUserId)).toEqual(expect.arrayContaining(["9001", "9002", "9003"]));
    await linkDeviceUser(hr, "9001", empId);
    await linkDeviceUser(hr, "9002", agentId);
    expect((await unlinkedDeviceUsers()).map((u) => u.deviceUserId)).not.toContain("9001");

    const id = (await db.selectFrom("hrDevices").select("id").executeTakeFirstOrThrow()).id;
    await revokeDevice(admin, id);
    expect((await post(body, key)).status).toBe(401);
  });

  it("builds the month from punches, with agent hours and HR corrections", async () => {
    const hr = await viewer("compliance@lsre.example", "hr");
    const m = await employeeMonth(hr, empId, 2026, 11);
    const day = (d: string) => m.days.find((x) => x.day === d)!;
    expect(day("2026-11-02")).toMatchObject({ status: "late", lateMin: 25, timeOut: 19 * 60 + 2 });
    expect(day("2026-11-03").status).toBe("no_time_out");
    expect(day("2026-11-04").status).toBe("absent");
    expect(day("2026-11-08").status).toBe("off");
    // Before the first punch the machine ever sent there's no data, not absence.
    expect((await employeeMonth(hr, empId, 2026, 10)).days.find((x) => x.day === "2026-10-31")?.status).toBe("no_data");

    const agent = await employeeMonth(hr, agentId, 2026, 11);
    expect(agent.days.find((x) => x.day === "2026-11-02")).toMatchObject({ status: "present", lateMin: 0 });

    // Staff see only their own.
    const staff = await viewer("agent.alex@lsre.example", "employee", agentId);
    expect((await employeeMonth(staff, agentId, 2026, 11)).days.length).toBe(30);
    expect(await errorCode(employeeMonth(staff, empId, 2026, 11))).toBe("forbidden");
    expect(await errorCode(saveAttendanceEdit(staff, { employeeId: empId, day: "2026-11-04", status: "present", timeIn: "09:00", timeOut: "19:00", note: null }))).toBe("forbidden");

    await saveAttendanceEdit(hr, { employeeId: empId, day: "2026-11-04", status: "present", timeIn: "09:00", timeOut: "19:00", note: "Machine down" });
    await saveAttendanceEdit(hr, { employeeId: empId, day: "2026-11-02", status: "absent", timeIn: null, timeOut: null, note: null });
    let after = await employeeMonth(hr, empId, 2026, 11);
    expect(after.days.find((x) => x.day === "2026-11-04")).toMatchObject({ status: "present", edited: true, label: "Machine down" });
    expect(after.days.find((x) => x.day === "2026-11-02")?.status).toBe("absent");
    await deleteAttendanceEdit(hr, empId, "2026-11-02");
    after = await employeeMonth(hr, empId, 2026, 11);
    expect(after.days.find((x) => x.day === "2026-11-02")?.status).toBe("late");

    const team = await teamMonth(hr, 2026, 11, "Tester");
    expect(team.map((r) => r.id).sort()).toEqual([empId, agentId].sort());
    const csv = await attendanceCsv(hr, "2026-11-02", "2026-11-04");
    expect(csv).toContain("Punch Tester,,2026-11-02,Mon,Late,09:40,19:02,25");
    expect(csv).toContain("Machine down");
    expect(await errorCode(attendanceCsv(hr, "2026-01-01", "2026-06-01"))).toBe("invalid_input");
  });
});
