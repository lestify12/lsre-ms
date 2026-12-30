import { describe, expect, it } from "vitest";
import { buildDay, clockDay, dubaiParts, summarize, type DayInput } from "@/lib/hris/attendance";

const t = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
// 2027-01-04 is a Monday, 2027-01-09 a Saturday, 2027-01-10 a Sunday.
const MON = "2027-01-04";
const SAT = "2027-01-09";

describe("HRIS attendance rules", () => {
  it("reads the day's first and last punch, late after 09:15 and lunch off", () => {
    const d = clockDay([t("09:10"), t("13:00"), t("19:05")], { agent: false, day: MON });
    expect(d).toMatchObject({ timeIn: t("09:10"), timeOut: t("19:05"), lateMin: 0, earlyMin: 0, workedMin: 9 * 60 + 55 - 60, status: "present" });
    const late = clockDay([t("09:40"), t("18:30")], { agent: false, day: MON });
    expect(late).toMatchObject({ status: "late", lateMin: 25, earlyMin: 30 });
  });

  it("gives agents until 10:15 and doesn't need their time out", () => {
    expect(clockDay([t("10:10")], { agent: true, day: MON })).toMatchObject({ status: "present", timeOut: null, lateMin: 0 });
    expect(clockDay([t("10:20")], { agent: true, day: MON })).toMatchObject({ status: "late", lateMin: 5 });
  });

  it("treats a double tap as one punch, and a lone evening punch as a time out", () => {
    expect(clockDay([t("09:00"), t("09:05")], { agent: false, day: MON })).toMatchObject({ timeIn: t("09:00"), timeOut: null, status: "no_time_out" });
    expect(clockDay([t("09:00")], { agent: false, day: MON, stillOpen: true }).status).toBe("in");
    expect(clockDay([t("18:50")], { agent: false, day: MON })).toMatchObject({ timeIn: null, timeOut: t("18:50"), status: "no_time_in" });
    // Saturday ends at 16:00.
    expect(clockDay([t("09:00"), t("16:00")], { agent: false, day: SAT })).toMatchObject({ earlyMin: 0, status: "present" });
    expect(clockDay([t("15:30")], { agent: false, day: SAT }).status).toBe("no_time_in");
  });

  it("puts corrections, Sundays, holidays, leave and events before the machine", () => {
    const base: DayInput = { day: MON, today: "2027-01-20", nowMin: 600, dataStart: "2027-01-01", hireDate: "2026-01-01", tracked: true, agent: false, punches: [] };
    expect(buildDay(base).status).toBe("absent");
    expect(buildDay({ ...base, dataStart: "2027-01-05" }).status).toBe("no_data");
    expect(buildDay({ ...base, hireDate: "2027-01-05" }).status).toBe("no_data");
    expect(buildDay({ ...base, day: "2027-01-10" }).status).toBe("off");
    expect(buildDay({ ...base, holiday: "New Year" })).toMatchObject({ status: "holiday", label: "New Year" });
    expect(buildDay({ ...base, leave: { typeName: "Annual Leave", unpaid: false } }).status).toBe("leave");
    expect(buildDay({ ...base, event: "Expo" }).status).toBe("event");
    expect(buildDay({ ...base, tracked: false }).status).toBe("not_tracked");
    expect(buildDay({ ...base, day: "2027-01-25" }).status).toBe("upcoming");
    const fixed = buildDay({ ...base, punches: [t("11:00")], edit: { status: "present", timeIn: t("09:00"), timeOut: t("19:00"), note: "Machine down" } });
    expect(fixed).toMatchObject({ status: "present", edited: true, label: "Machine down", lateMin: 0 });
    expect(buildDay({ ...base, edit: { status: "absent", timeIn: null, timeOut: null, note: null } }).status).toBe("absent");
  });

  it("counts the month and reads punches in Dubai time", () => {
    const base: DayInput = { day: MON, today: "2027-01-20", nowMin: 600, dataStart: "2027-01-01", hireDate: null, tracked: true, agent: false, punches: [] };
    const days = [
      buildDay({ ...base, punches: [t("09:00"), t("19:00")] }),
      buildDay({ ...base, day: "2027-01-05", punches: [t("09:30"), t("19:00")] }),
      buildDay({ ...base, day: "2027-01-06" }),
      buildDay({ ...base, day: "2027-01-07", punches: [t("09:20")] }),
      buildDay({ ...base, day: "2027-01-10" }),
    ];
    expect(summarize(days)).toMatchObject({ present: 3, late: 2, noTimeOut: 1, absent: 1, workingDays: 4, lateMin: 20 });
    expect(dubaiParts("2027-01-04T05:10:00Z")).toEqual({ day: MON, minute: t("09:10") });
    expect(dubaiParts("2027-01-04T21:30:00Z")).toEqual({ day: "2027-01-05", minute: t("01:30") });
  });
});
