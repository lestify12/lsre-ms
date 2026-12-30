import Link from "next/link";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan, yearsOfService } from "@/lib/hris/rules";
import { listHolidays, monthHighlights, staffCounts } from "@/lib/services/hris";
import { MonthCalendar, dubaiToday, monthParam } from "../calendar";
import { HrIcon } from "../icons";
import { Avatar, Card, CardTitle, MONTHS, StatCard, fmtDate } from "../ui";
import { getDb } from "@/lib/db";
import { SignLettersCard } from "../asset-ui";
import { leaveSummary, pendingLeaveCount, whoIsOff } from "@/lib/services/hris-leave";
import { presentToday } from "@/lib/services/hris-attendance";
import { LeaveStatusPill, LeaveTypeTag, dateRange } from "../leave-ui";

export const metadata = { title: "Dashboard" };

export default async function HrisDashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  const { year, month } = monthParam((await searchParams).m);
  const today = dubaiToday();
  const manager = hrCan(viewer, "seeEmployees");
  const weekEnd = new Date(`${today}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
  const [highlights, counts, nextHolidays, me, off, pending, myLeave, present] = await Promise.all([
    monthHighlights(year, month),
    hrCan(viewer, "seeEmployees") ? staffCounts() : null,
    listHolidays(today, `${Number(today.slice(0, 4)) + 1}-12-31`),
    viewer.employeeId
      ? getDb()
          .selectFrom("hrEmployees as e")
          .leftJoin("hrDepartments as d", "d.code", "e.departmentCode")
          .select(["e.hireDate", "e.jobTitle", "d.name as departmentName"])
          .where("e.id", "=", viewer.employeeId)
          .executeTakeFirst()
      : null,
    manager ? whoIsOff(today, weekEnd.toISOString().slice(0, 10)) : [],
    manager ? pendingLeaveCount() : 0,
    viewer.employeeId ? leaveSummary(viewer.employeeId, Number(today.slice(0, 4))) : null,
    manager ? presentToday() : null,
  ]);
  const offToday = new Set(off.filter((o) => o.startDate <= today && o.endDate >= today).map((o) => o.employeeId)).size;
  const annual = myLeave?.balances.find((b) => b.code === "ANNUAL");
  const biennial = myLeave?.balances.find((b) => b.code === "BIENNIAL");
  const leaveLeft = annual || biennial ? Math.max(annual?.available ?? 0, biennial?.available ?? 0) : null;
  const marks = new Map<number, Set<"holiday" | "birthday" | "event">>();
  const mark = (d: number, k: "holiday" | "birthday" | "event") => marks.set(d, (marks.get(d) ?? new Set()).add(k));
  for (const h of highlights.holidays) mark(Number(h.day.slice(8, 10)), "holiday");
  for (const b of highlights.birthdays) mark(b.day, "birthday");
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  for (const ev of highlights.events) {
    for (let d = 1; d <= 31; d++) {
      const iso = `${monthStart.slice(0, 8)}${String(d).padStart(2, "0")}`;
      if (iso >= ev.startDay && iso <= ev.endDay) mark(d, "event");
    }
  }
  const nextHoliday = nextHolidays[0];
  const service = me?.hireDate ? yearsOfService(me.hireDate) : null;

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
      <div className="min-w-0 space-y-5">
        <section className="hr-gradient relative overflow-hidden rounded-[1.25rem] p-6 text-white shadow-lg shadow-blue-900/20 sm:p-7">
          <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-white/10" />
          <div className="pointer-events-none absolute -right-24 -bottom-24 size-64 rounded-full bg-white/5" />
          <h2 className="text-2xl font-bold">Welcome Back, {viewer.firstName}!</h2>
          <p className="mt-1 text-sm text-blue-100">
            {nextHoliday ? `Next holiday: ${nextHoliday.name}, ${fmtDate(nextHoliday.day)}.` : "Here's what's happening at Luxe Signature this month."}
          </p>
          <Link href="/me" className="mt-5 inline-flex rounded-xl bg-white px-4 py-2 text-sm font-semibold text-blue-900 shadow-sm hover:bg-blue-50">
            View my profile
          </Link>
        </section>

        {counts ? (
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <StatCard label="Total Employees" value={counts.total} icon="users" href="/employees" />
            <StatCard label="Present Today" value={present ? `${present.present} / ${present.total}` : "—"} icon="userCheck" tone="green" href="/team-attendance" />
            <StatCard label="On Leave Today" value={offToday + counts.on_leave} icon="calendar" tone="sky" href="/approvals?status=approved" />
            <StatCard label="Waiting for Approval" value={pending} icon="approvals" tone={pending ? "rose" : "green"} href="/approvals" />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <StatCard label="Department" value={<span className="text-lg">{me?.departmentName ?? "—"}</span>} icon="briefcase" />
            <StatCard label="Years of Service" value={service === null ? "—" : service.toFixed(1)} icon="award" tone="violet" />
            <StatCard label="Annual Leave Left" value={leaveLeft === null ? "—" : `${leaveLeft} d`} icon="calendar" tone="sky" href="/requests" />
            <StatCard label="Next Holiday" value={<span className="text-lg">{nextHoliday ? fmtDate(nextHoliday.day, { month: "short", day: "numeric" }) : "—"}</span>} icon="party" tone="green" />
          </div>
        )}

        {manager ? (
          <Card className="p-5">
            <CardTitle icon="calendar" aside={<Link href="/approvals?status=approved" className="text-[13px] font-semibold text-blue-700 hover:underline">All leave</Link>}>
              Who&apos;s off this week
            </CardTitle>
            {off.length ? (
              <ul className="divide-y divide-slate-100">
                {off.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 py-2">
                    <Avatar first={o.firstName} last={o.lastName} color={o.avatarColor} size="sm" />
                    <span className="min-w-32 flex-1 text-[13px] font-semibold text-slate-800">
                      {o.firstName} {o.lastName}
                    </span>
                    <LeaveTypeTag name={o.typeName} color={o.typeColor} />
                    <span className="w-44 text-right text-[13px] text-slate-500">{dateRange(o.startDate, o.endDate)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-400">Everyone is in this week.</p>
            )}
          </Card>
        ) : null}

        <SignLettersCard viewer={viewer} />

        {myLeave ? (
          <Card className="p-5">
            <CardTitle icon="requests" aside={<Link href="/requests" className="text-[13px] font-semibold text-blue-700 hover:underline">Request leave</Link>}>
              My leave
            </CardTitle>
            {myLeave.requests.length ? (
              <ul className="divide-y divide-slate-100">
                {myLeave.requests.slice(0, 4).map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-2 text-[13px]">
                    <span className="min-w-32 flex-1">
                      <LeaveTypeTag name={r.typeName} color={r.typeColor} />
                    </span>
                    <span className="text-slate-500">{dateRange(r.startDate, r.endDate)}</span>
                    <LeaveStatusPill status={r.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-400">No leave requests yet.</p>
            )}
          </Card>
        ) : null}

        <Card className="p-5">
          <CardTitle icon="clock">Coming to the HRIS</CardTitle>
          <p className="text-sm text-slate-500">
            Recruitment and offboarding are being moved over from the old HRIS and will appear
            in the menu as each one is ready.
          </p>
        </Card>
      </div>

      <div className="space-y-5">
        <Card className="p-5">
          <MonthCalendar year={year} month={month} basePath="/" marks={marks} />
        </Card>
        <Card className="p-5">
          <CardTitle>Holidays, Birthdays &amp; Anniversaries</CardTitle>
          <Section title="Schedule & holidays">
            {highlights.holidays.length || highlights.events.length ? (
              <>
                {highlights.holidays.map((h) => (
                  <Row key={h.day} icon="party" tone="bg-violet-50 text-violet-600" title={h.name} sub={fmtDate(h.day, { month: "short", day: "numeric", year: "numeric" })} />
                ))}
                {highlights.events.map((e) => (
                  <Row key={e.id} icon="calendar" tone="bg-sky-50 text-sky-600" title={e.name} sub={e.startDay === e.endDay ? fmtDate(e.startDay) : `${fmtDate(e.startDay, { month: "short", day: "numeric" })} – ${fmtDate(e.endDay)}`} />
                ))}
              </>
            ) : (
              <None>No holidays in {MONTHS[month - 1]}.</None>
            )}
          </Section>
          <Section title="Birthdays">
            {highlights.birthdays.length ? (
              highlights.birthdays.map((b) => (
                <div key={b.id} className="flex items-center gap-3 rounded-xl px-1 py-1.5">
                  <Avatar first={b.firstName} last={b.lastName} color={b.avatarColor} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-slate-800">
                      {b.firstName} {b.lastName}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {MONTHS[month - 1].slice(0, 3)} {b.day}
                    </span>
                  </span>
                  <HrIcon name="cake" className="size-4 text-pink-400" />
                </div>
              ))
            ) : (
              <None>No birthdays in {MONTHS[month - 1]}.</None>
            )}
          </Section>
          <Section title="Work anniversaries">
            {highlights.anniversaries.length ? (
              highlights.anniversaries.map((a) => (
                <div key={a.id} className="flex items-center gap-3 rounded-xl px-1 py-1.5">
                  <Avatar first={a.firstName} last={a.lastName} color={a.avatarColor} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-slate-800">
                      {a.firstName} {a.lastName}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {a.years} year{a.years === 1 ? "" : "s"} · {MONTHS[month - 1].slice(0, 3)} {a.day}
                    </span>
                  </span>
                  <HrIcon name="award" className="size-4 text-amber-500" />
                </div>
              ))
            ) : (
              <None>No work anniversaries in {MONTHS[month - 1]}.</None>
            )}
          </Section>
        </Card>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-4 first:mt-0">
      <p className="mb-1.5 text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Row({ icon, tone, title, sub }: { icon: "party" | "calendar"; tone: string; title: string; sub: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-100 px-3 py-2">
      <span className={`grid size-8 place-items-center rounded-lg ${tone}`}>
        <HrIcon name={icon} className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold text-slate-800">{title}</span>
        <span className="block text-[11px] text-slate-400">{sub}</span>
      </span>
    </div>
  );
}

function None({ children }: { children: React.ReactNode }) {
  return <p className="px-1 py-1 text-xs text-slate-400">{children}</p>;
}
