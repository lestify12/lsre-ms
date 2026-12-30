import Link from "next/link";
import { DAY_STATUS_LABEL, hhmm, type Day, type DayStatus, type MonthSummary } from "@/lib/hris/attendance";
import { shiftMonth } from "./calendar";
import { HrIcon } from "./icons";
import { MONTHS, StatCard, cx } from "./ui";

export const DAY_TONE: Record<DayStatus, string> = {
  present: "bg-emerald-50 text-emerald-700",
  not_tracked: "bg-emerald-50 text-emerald-700",
  late: "bg-amber-50 text-amber-700",
  no_time_out: "bg-orange-50 text-orange-700",
  no_time_in: "bg-orange-50 text-orange-700",
  in: "bg-sky-50 text-sky-700",
  absent: "bg-rose-50 text-rose-700",
  leave: "bg-violet-50 text-violet-700",
  event: "bg-cyan-50 text-cyan-700",
  holiday: "bg-fuchsia-50 text-fuchsia-700",
  off: "bg-slate-100 text-slate-500",
  upcoming: "",
  no_data: "",
};

export function DayChip({ d }: { d: Day }) {
  if (d.status === "upcoming" || d.status === "no_data") return null;
  return <span className={cx("inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold", DAY_TONE[d.status])}>{DAY_STATUS_LABEL[d.status]}</span>;
}

export function times(d: Day) {
  if (d.timeIn == null && d.timeOut == null) return null;
  return `${hhmm(d.timeIn) ?? "—"} – ${hhmm(d.timeOut) ?? "—"}`;
}

export function MonthNav({ year, month, href }: { year: number; month: number; href: (m: string) => string }) {
  return (
    <div className="flex items-center gap-1">
      <Link href={href(shiftMonth(year, month, -1))} className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Previous month">
        <HrIcon name="chevronLeft" className="size-4" />
      </Link>
      <span className="min-w-32 text-center text-[13px] font-semibold text-slate-800">
        {MONTHS[month - 1]} {year}
      </span>
      <Link href={href(shiftMonth(year, month, 1))} className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Next month">
        <HrIcon name="chevronRight" className="size-4" />
      </Link>
    </div>
  );
}

export function SummaryCards({ s }: { s: MonthSummary }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <StatCard label="Present" value={s.present} icon="userCheck" tone="green" />
      <StatCard label="Late" value={s.late} icon="clock" tone="amber" />
      <StatCard label="No Time Out" value={s.noTimeOut} icon="logout" tone="rose" />
      <StatCard label="Absent" value={s.absent} icon="x" tone="rose" />
      <StatCard label="Leave / Event" value={s.leave + s.event} icon="calendar" tone="violet" />
    </div>
  );
}

/** A Monday-first month of days with their status and times. `dayHref` makes days clickable (HR corrections). */
export function Timesheet({ days, year, month, today, dayHref }: { days: Day[]; year: number; month: number; today: string; dayHref?: (day: string) => string }) {
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (Day | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const t = times(d);
          const body = (
            <>
              <div className="flex items-center justify-between">
                <span className={cx("text-[12px] font-semibold", d.day === today ? "grid size-6 place-items-center rounded-full bg-blue-600 text-white" : "text-slate-700")}>{Number(d.day.slice(8))}</span>
                {d.edited ? <HrIcon name="pencil" className="size-3 text-slate-400" /> : null}
              </div>
              <div className="mt-1 space-y-0.5">
                <DayChip d={d} />
                {d.label ? <p className="truncate text-[10px] text-slate-500">{d.label}</p> : null}
                {t ? <p className="text-[10px] text-slate-500 tabular-nums">{t}</p> : null}
              </div>
            </>
          );
          const cls = cx("min-h-20 rounded-xl border p-1.5 text-left sm:p-2", d.status === "off" ? "border-slate-100 bg-slate-50/60" : "border-slate-100 bg-white", d.status === "no_data" && "opacity-50");
          return dayHref ? (
            <Link key={d.day} href={dayHref(d.day)} className={cx(cls, "transition hover:border-blue-300 hover:shadow-sm")}>
              {body}
            </Link>
          ) : (
            <div key={d.day} className={cls}>
              {body}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[10px]">
        {(["present", "late", "no_time_out", "absent", "leave", "event", "holiday", "off"] as const).map((s) => (
          <span key={s} className={cx("rounded-md px-1.5 py-0.5 font-semibold", DAY_TONE[s])}>
            {DAY_STATUS_LABEL[s]}
          </span>
        ))}
      </div>
    </div>
  );
}
