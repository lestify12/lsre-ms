import { requireHrViewer } from "@/lib/hris/access";
import { DAY_STATUS_LABEL, endOfDay, hhmm } from "@/lib/hris/attendance";
import { dubaiNow, employeeMonth, lastSync } from "@/lib/services/hris-attendance";
import { monthParam } from "../../calendar";
import { MonthNav, SummaryCards, Timesheet } from "../../timesheet";
import { Card, CardTitle, cx, fmtDate } from "../../ui";

export const metadata = { title: "Attendance" };

function ago(at: Date) {
  const min = Math.round((Date.now() - at.getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!viewer.employeeId) {
    return (
      <Card className="mx-auto max-w-md p-8 text-center">
        <p className="text-lg font-semibold text-slate-900">No staff record yet</p>
        <p className="mt-1 text-sm text-slate-500">Attendance needs a staff record. Ask HR to add you.</p>
      </Card>
    );
  }
  const { year, month } = monthParam((await searchParams).m);
  const now = dubaiNow();
  const [month0, todayRow, synced] = await Promise.all([
    employeeMonth(viewer, viewer.employeeId, year, month),
    employeeMonth(viewer, viewer.employeeId, Number(now.day.slice(0, 4)), Number(now.day.slice(5, 7))),
    lastSync(),
  ]);
  const today = todayRow.days.find((d) => d.day === now.day);
  const end = endOfDay(now.day);
  const left = Math.max(0, end - now.minute);
  const ring = !today || today.timeIn == null ? "border-blue-200 text-blue-600" : today.timeOut == null && todayRow.person.agent !== true ? "border-rose-200 text-rose-600" : "border-emerald-200 text-emerald-600";
  const message = !todayRow.tracked
    ? "You aren't on the fingerprint machine, so you're counted present on working days."
    : !today || ["off", "holiday", "leave", "event"].includes(today.status)
      ? today?.label ? `${DAY_STATUS_LABEL[today.status]}: ${today.label}` : "No work today."
      : today.timeIn == null
        ? "No time in yet today."
        : today.timeOut == null && !todayRow.person.agent
          ? left > 0 ? "You haven't clocked out yet. Remember to punch out when you leave." : "No time out yet: punch out on the machine when you leave."
          : todayRow.person.agent && today.timeOut == null
            ? "Clocked in. Agents don't need to clock out."
            : "Clocked in and out. See you tomorrow.";

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <section className="hr-gradient relative overflow-hidden rounded-[1.25rem] p-6 text-white shadow-lg">
          <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-white/10" />
          <div className="flex flex-wrap items-center gap-6">
            <div className={cx("grid size-24 shrink-0 place-items-center rounded-full border-[6px] bg-white text-center", ring)}>
              <span className="text-lg font-bold">{hhmm(today?.timeIn ?? null) ?? "--:--"}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold tracking-[0.12em] text-blue-100/80 uppercase">Today · {fmtDate(now.day, { weekday: "long", month: "short", day: "numeric" })}</p>
              <p className="mt-1 text-2xl font-bold">{today && DAY_STATUS_LABEL[today.status] ? DAY_STATUS_LABEL[today.status] : "Not in yet"}</p>
              <p className="mt-1 text-sm text-blue-100">{message}</p>
              <div className="mt-3 flex flex-wrap gap-4 text-[13px]">
                <span>In: <b>{hhmm(today?.timeIn ?? null) ?? "—"}</b></span>
                <span>Out: <b>{hhmm(today?.timeOut ?? null) ?? "—"}</b></span>
                <span>
                  Work ends: <b>{hhmm(end)}</b>
                  {left > 0 && now.day.length ? ` · ${Math.floor(left / 60)}h ${left % 60}m left` : ""}
                </span>
              </div>
            </div>
          </div>
        </section>
        <Card className="p-5">
          <CardTitle icon="fingerprint">Fingerprint machine</CardTitle>
          <p className={cx("text-sm font-semibold", synced ? "text-emerald-600" : "text-slate-400")}>{synced ? "Connected" : "Not connected yet"}</p>
          <p className="mt-1 text-[13px] text-slate-500">{synced ? `Last update ${ago(synced)} · ${synced.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" })}` : "Punches show here once the office machine is linked."}</p>
          <p className="mt-3 text-[11px] text-slate-400">
            Late after {todayRow.person.agent ? "10:15" : "09:15"}. Work ends 19:00 (Saturday 16:00). Wrong day? Ask HR to correct it.
          </p>
        </Card>
      </div>

      <SummaryCards s={month0.summary} />

      <Card className="p-5">
        <CardTitle icon="calendar" aside={<MonthNav year={year} month={month} href={(m) => `/attendance?m=${m}`} />}>
          My Timesheet
        </CardTitle>
        <Timesheet days={month0.days} year={year} month={month} today={now.day} />
      </Card>
    </div>
  );
}
