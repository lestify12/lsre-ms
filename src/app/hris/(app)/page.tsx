import Link from "next/link";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan, yearsOfService } from "@/lib/hris/rules";
import { listHolidays, monthHighlights, staffCounts } from "@/lib/services/hris";
import { MonthCalendar, dubaiToday, monthParam } from "../calendar";
import { HrIcon } from "../icons";
import { Avatar, Card, CardTitle, MONTHS, StatCard, fmtDate } from "../ui";
import { getDb } from "@/lib/db";

export const metadata = { title: "Dashboard" };

export default async function HrisDashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  const { year, month } = monthParam((await searchParams).m);
  const today = dubaiToday();
  const [highlights, counts, nextHolidays, me] = await Promise.all([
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
  ]);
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
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Total Employees" value={counts.total} icon="users" href="/employees" />
            <StatCard label="On Probation" value={counts.probation} icon="hourglass" tone="amber" href="/employees?status=probation" />
            <StatCard label="On Leave" value={counts.on_leave} icon="calendar" tone="sky" href="/employees?status=on_leave" />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Department" value={<span className="text-lg">{me?.departmentName ?? "—"}</span>} icon="briefcase" />
            <StatCard label="Years of Service" value={service === null ? "—" : service.toFixed(1)} icon="award" tone="violet" />
            <StatCard label="Next Holiday" value={<span className="text-lg">{nextHoliday ? fmtDate(nextHoliday.day, { month: "short", day: "numeric" }) : "—"}</span>} icon="party" tone="green" />
          </div>
        )}

        <Card className="p-5">
          <CardTitle icon="requests">Coming to the HRIS</CardTitle>
          <p className="text-sm text-slate-500">
            Leave requests, attendance from the fingerprint machine, payroll and payslips, cash advances, documents, company assets, recruitment and offboarding are being moved over from the old HRIS
            and will appear in the menu as each one is ready.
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
