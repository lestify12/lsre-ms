import Link from "next/link";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { dubaiNow, teamMonth, unlinkedDeviceUsers } from "@/lib/services/hris-attendance";
import { getDb } from "@/lib/db";
import { MachineLinks } from "../../machine-links";
import { monthParam } from "../../calendar";
import { HrIcon } from "../../icons";
import { PersonCell } from "../../leave-ui";
import { DayChip, MonthNav, times } from "../../timesheet";
import { Card, CardTitle, Empty, NoAccess, StatCard } from "../../ui";

export const metadata = { title: "Team Attendance" };

export default async function TeamAttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seeEmployees")) return <NoAccess />;
  const sp = await searchParams;
  const { year, month } = monthParam(sp.m);
  const q = typeof sp.q === "string" ? sp.q : "";
  const canLink = hrCan(viewer, "manageEmployees");
  const [rows, deviceUsers, noDevice] = await Promise.all([
    teamMonth(viewer, year, month, q),
    canLink ? unlinkedDeviceUsers() : Promise.resolve([]),
    canLink
      ? getDb().selectFrom("hrEmployees").select(["id", "firstName", "lastName"]).where("deviceUserId", "is", null).where("status", "!=", "terminated").orderBy("firstName").execute()
      : Promise.resolve([]),
  ]);
  const now = dubaiNow();
  const m = `${year}-${String(month).padStart(2, "0")}`;
  const inNow = rows.filter((r) => r.today && ["present", "late", "in", "no_time_out", "no_time_in", "not_tracked"].includes(r.today.status)).length;
  const lateNow = rows.filter((r) => r.today?.status === "late").length;
  const notIn = rows.filter((r) => r.tracked && r.today && (r.today.status === "upcoming" || r.today.status === "absent")).length;
  const notLinked = rows.filter((r) => !r.deviceUserId && r.hrRole !== "director").length;
  const monthStart = `${m}-01`;
  const monthEnd = `${m}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0")}`;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="In Today" value={`${inNow} / ${rows.length}`} icon="userCheck" tone="green" />
        <StatCard label="Late Today" value={lateNow} icon="clock" tone="amber" />
        <StatCard label="Not In Yet" value={notIn} icon="hourglass" tone="rose" />
        <StatCard label="Not on the Machine" value={notLinked} icon="fingerprint" tone="slate" href={hrCan(viewer, "manageAccounts") ? "/settings#machine" : undefined} />
      </div>
      {deviceUsers.length ? (
        <Card className="p-5">
          <MachineLinks users={deviceUsers} people={noDevice} />
        </Card>
      ) : null}

      <Card className="p-5">
        <CardTitle icon="teamCalendar" aside={<MonthNav year={year} month={month} href={(x) => `/team-attendance?m=${x}${q ? `&q=${encodeURIComponent(q)}` : ""}`} />}>
          Team Attendance
        </CardTitle>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <form action="/team-attendance" className="flex items-center gap-2">
            <input type="hidden" name="m" value={m} />
            <label className="relative">
              <span className="sr-only">Search by name</span>
              <HrIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input name="q" defaultValue={q} placeholder="Search by name" className="w-56 rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-[13px] focus:border-blue-600 focus:outline-none" />
            </label>
          </form>
          <form action="/attendance-export" className="flex flex-wrap items-center gap-2 text-[13px]">
            <label className="text-slate-500">
              From <input type="date" name="from" defaultValue={monthStart} required className="ml-1 rounded-lg border border-slate-200 px-2 py-1.5" />
            </label>
            <label className="text-slate-500">
              To <input type="date" name="to" defaultValue={monthEnd} required className="ml-1 rounded-lg border border-slate-200 px-2 py-1.5" />
            </label>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
              Export CSV
            </button>
          </form>
        </div>
        {rows.length === 0 ? (
          <Empty>No staff found.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  <th className="py-2 font-semibold">Employee</th>
                  <th className="py-2 font-semibold">Today</th>
                  <th className="py-2 text-center font-semibold">Present</th>
                  <th className="py-2 text-center font-semibold">Late</th>
                  <th className="py-2 text-center font-semibold">No out</th>
                  <th className="py-2 text-center font-semibold">Absent</th>
                  <th className="py-2 text-center font-semibold">Leave</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5">
                      <PersonCell first={r.firstName} last={r.lastName} color={r.avatarColor} sub={r.tracked ? (r.departmentName ?? "—") : r.hrRole === "director" ? "Director · not tracked" : "Not on the machine"} />
                    </td>
                    <td className="py-2.5">
                      {r.today ? (
                        <span className="flex items-center gap-2">
                          <DayChip d={r.today} />
                          <span className="text-[12px] text-slate-500 tabular-nums">{times(r.today) ?? (r.today.status === "upcoming" && r.today.day === now.day ? "Not in yet" : "")}</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2.5 text-center font-semibold text-emerald-700">{r.summary.present}</td>
                    <td className="py-2.5 text-center font-semibold text-amber-700">{r.summary.late || "—"}</td>
                    <td className="py-2.5 text-center font-semibold text-orange-700">{r.summary.noTimeOut || "—"}</td>
                    <td className="py-2.5 text-center font-semibold text-rose-700">{r.summary.absent || "—"}</td>
                    <td className="py-2.5 text-center font-semibold text-violet-700">{r.summary.leave + r.summary.event || "—"}</td>
                    <td className="py-2.5 text-right">
                      <Link href={`/team-attendance/${r.id}?m=${m}`} className="rounded-lg px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-50">
                        Timesheet
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
