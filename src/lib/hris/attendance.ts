/**
 * Attendance rules, as in the LUXE-HRIS:
 * - The day's first punch is the time in, the last the time out (a second punch within 10 minutes is a double tap).
 * - Late after 09:15; agents (departments with agent rules) after 10:15, and they don't need to clock out.
 * - Work ends at 19:00, 16:00 on Saturdays; one lunch hour comes off the time worked. Sunday is off.
 * - A lone punch nearer the end of the day than the start is a time out (forgot to clock in).
 * - Directors and people not on the machine are counted present.
 * - HR's corrections always win over the machine.
 * Changed from the old HRIS: a past working day with nothing at all counts as absent, not as leave.
 */

export const DUBAI_OFFSET_MIN = 4 * 60;
export const LATE_AFTER = 9 * 60 + 15;
export const AGENT_LATE_AFTER = 10 * 60 + 15;
export const END_WEEKDAY = 19 * 60;
export const END_SATURDAY = 16 * 60;
export const LUNCH_MIN = 60;
export const DOUBLE_TAP_MIN = 10;

export type DayStatus =
  | "present"
  | "late"
  | "no_time_out"
  | "no_time_in"
  | "in"
  | "absent"
  | "leave"
  | "event"
  | "holiday"
  | "off"
  | "not_tracked"
  | "upcoming"
  | "no_data";

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  present: "Present",
  late: "Late",
  no_time_out: "No time out",
  no_time_in: "No time in",
  in: "Clocked in",
  absent: "Absent",
  leave: "Leave",
  event: "Event",
  holiday: "Holiday",
  off: "Off",
  not_tracked: "Present",
  upcoming: "",
  no_data: "",
};

export const EDIT_STATUSES = ["present", "absent", "on_leave", "off"] as const;
export type EditStatus = (typeof EDIT_STATUSES)[number];
export const EDIT_STATUS_LABEL: Record<EditStatus, string> = { present: "Present", absent: "Absent", on_leave: "On leave", off: "Day off" };

/** A punch's Dubai day and minute of the day. */
export function dubaiParts(ts: Date | string): { day: string; minute: number } {
  const d = new Date(new Date(ts).getTime() + DUBAI_OFFSET_MIN * 60_000);
  return { day: d.toISOString().slice(0, 10), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

export function weekday(day: string) {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export function endOfDay(day: string) {
  return weekday(day) === 6 ? END_SATURDAY : END_WEEKDAY;
}

export function hhmm(min: number | null | undefined) {
  if (min == null) return null;
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

export function parseHhmm(v: string | null | undefined): number | null {
  const m = v ? /^(\d{1,2}):(\d{2})/.exec(v) : null;
  if (!m) return null;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return n >= 0 && n < 24 * 60 ? n : null;
}

export type Clocking = {
  timeIn: number | null;
  timeOut: number | null;
  lateMin: number;
  earlyMin: number;
  workedMin: number | null;
  /** Needed a time out and has none (also when the day is late). */
  noOut: boolean;
};

/**
 * One day from its punches (minutes of the day). `stillOpen` is true for today before work ends, when a missing time
 * out isn't a problem yet.
 */
export function clockDay(punches: number[], o: { agent: boolean; day: string; stillOpen?: boolean }): Clocking & { status: DayStatus } {
  const p = [...new Set(punches)].sort((a, b) => a - b);
  const late = o.agent ? AGENT_LATE_AFTER : LATE_AFTER;
  const end = endOfDay(o.day);
  let timeIn: number | null = p[0] ?? null;
  let timeOut: number | null = p.length > 1 && p.at(-1)! - p[0] > DOUBLE_TAP_MIN ? p.at(-1)! : null;
  if (p.length > 0 && timeOut == null && !o.agent && Math.abs(end - p[0]) < Math.abs(p[0] - late)) {
    timeOut = p[0];
    timeIn = null;
  }
  return withStatus({ timeIn, timeOut }, o);
}

/** Late, early and worked minutes and the status for a time in and out (also for HR's corrections). */
export function withStatus(t: { timeIn: number | null; timeOut: number | null }, o: { agent: boolean; day: string; stillOpen?: boolean }): Clocking & { status: DayStatus } {
  const late = o.agent ? AGENT_LATE_AFTER : LATE_AFTER;
  const end = endOfDay(o.day);
  const lateMin = t.timeIn != null && t.timeIn > late ? t.timeIn - late : 0;
  const earlyMin = t.timeOut != null && t.timeOut < end && !o.agent ? end - t.timeOut : 0;
  const workedMin = t.timeIn != null && t.timeOut != null ? Math.max(0, t.timeOut - t.timeIn - LUNCH_MIN) : null;
  let status: DayStatus;
  if (t.timeIn == null) status = "no_time_in";
  else if (lateMin > 0) status = "late";
  else if (t.timeOut == null && !o.agent) status = o.stillOpen ? "in" : "no_time_out";
  else status = "present";
  const noOut = t.timeIn != null && t.timeOut == null && !o.agent && !o.stillOpen;
  return { ...t, lateMin, earlyMin, workedMin, noOut, status };
}

export type DayInput = {
  day: string;
  today: string;
  /** Minutes of the day now in Dubai, for today. */
  nowMin: number;
  dataStart: string | null;
  hireDate: string | null;
  tracked: boolean;
  agent: boolean;
  holiday?: string | null;
  event?: string | null;
  leave?: { typeName: string; unpaid: boolean } | null;
  edit?: { status: EditStatus; timeIn: number | null; timeOut: number | null; note: string | null } | null;
  punches: number[];
};

export type Day = Clocking & {
  day: string;
  status: DayStatus;
  /** Holiday, event or leave type name, or HR's note. */
  label: string | null;
  edited: boolean;
  /** Unpaid leave (taken off the salary). */
  unpaid: boolean;
};

const EMPTY: Clocking = { timeIn: null, timeOut: null, lateMin: 0, earlyMin: 0, workedMin: null, noOut: false };

export function buildDay(i: DayInput): Day {
  const base = { day: i.day, edited: false, unpaid: false, label: null as string | null, ...EMPTY };
  const sunday = weekday(i.day) === 0;
  if (i.hireDate && i.day < i.hireDate) return { ...base, status: "no_data" };
  if (i.edit) {
    const edited = { ...base, edited: true, label: i.edit.note };
    if (i.edit.status === "absent") return { ...edited, status: "absent" };
    if (i.edit.status === "on_leave") return { ...edited, status: "leave", label: i.edit.note ?? "Leave" };
    if (i.edit.status === "off") return { ...edited, status: "off" };
    const c = withStatus({ timeIn: i.edit.timeIn, timeOut: i.edit.timeOut }, { agent: i.agent, day: i.day });
    return { ...edited, ...c, status: i.edit.timeIn == null && i.edit.timeOut == null ? "present" : c.status };
  }
  if (sunday) return { ...base, status: "off" };
  if (i.holiday) return { ...base, status: "holiday", label: i.holiday };
  if (i.leave) return { ...base, status: "leave", unpaid: i.leave.unpaid, label: i.leave.unpaid ? `${i.leave.typeName} (unpaid)` : i.leave.typeName };
  if (i.event) return { ...base, status: "event", label: i.event };
  if (i.day > i.today) return { ...base, status: "upcoming" };
  if (!i.tracked) return { ...base, status: "not_tracked" };
  const stillOpen = i.day === i.today && i.nowMin < endOfDay(i.day);
  if (i.punches.length) return { ...base, ...clockDay(i.punches, { agent: i.agent, day: i.day, stillOpen }) };
  if (!i.dataStart || i.day < i.dataStart) return { ...base, status: "no_data" };
  if (i.day === i.today) return { ...base, status: "upcoming" };
  return { ...base, status: "absent" };
}

export type MonthSummary = { present: number; late: number; noTimeOut: number; absent: number; leave: number; event: number; workingDays: number; lateMin: number };

export function summarize(days: Day[]): MonthSummary {
  const s: MonthSummary = { present: 0, late: 0, noTimeOut: 0, absent: 0, leave: 0, event: 0, workingDays: 0, lateMin: 0 };
  for (const d of days) {
    if (["present", "late", "no_time_out", "no_time_in", "in", "not_tracked"].includes(d.status)) s.present++;
    if (d.status === "late") s.late++;
    if (d.noOut) s.noTimeOut++;
    if (d.status === "absent") s.absent++;
    if (d.status === "leave") s.leave++;
    if (d.status === "event") s.event++;
    if (!["off", "holiday", "upcoming", "no_data"].includes(d.status)) s.workingDays++;
    s.lateMin += d.lateMin;
  }
  return s;
}
