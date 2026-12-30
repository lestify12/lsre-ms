import Link from "next/link";
import { HrIcon } from "./icons";
import { MONTHS, cx } from "./ui";

/** "2026-12" from ?m=, else this month (Dubai). */
export function monthParam(value: string | string[] | undefined): { year: number; month: number } {
  const v = Array.isArray(value) ? value[0] : value;
  const match = v?.match(/^(\d{4})-(\d{2})$/);
  if (match && Number(match[2]) >= 1 && Number(match[2]) <= 12) return { year: Number(match[1]), month: Number(match[2]) };
  const [y, m] = dubaiToday().split("-").map(Number);
  return { year: y, month: m };
}

export function dubaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
}

export function shiftMonth(year: number, month: number, by: number) {
  const d = new Date(Date.UTC(year, month - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** A month grid (Sunday first) with marked days, as on the LUXE-HRIS dashboard. */
export function MonthCalendar({
  year,
  month,
  basePath,
  marks,
}: {
  year: number;
  month: number;
  basePath: string;
  /** Day of month → kinds of mark. */
  marks: Map<number, Set<"holiday" | "birthday" | "event">>;
}) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const today = dubaiToday();
  const cells: (number | null)[] = [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[15px] font-semibold text-slate-900">
          {MONTHS[month - 1]} {year}
        </p>
        <div className="flex gap-1">
          <Link href={`${basePath}?m=${shiftMonth(year, month, -1)}`} className="grid size-7 place-items-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-50" aria-label="Previous month" scroll={false}>
            <HrIcon name="chevronLeft" className="size-3.5" />
          </Link>
          <Link href={`${basePath}?m=${shiftMonth(year, month, 1)}`} className="grid size-7 place-items-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-50" aria-label="Next month" scroll={false}>
            <HrIcon name="chevronRight" className="size-3.5" />
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <span key={i} className="pb-1 text-[11px] font-semibold text-slate-400">
            {d}
          </span>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <span key={i} />;
          const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const m = marks.get(d);
          const weekend = (first + d - 1) % 7 === 0;
          return (
            <span key={i} className="flex flex-col items-center">
              <span
                className={cx(
                  "grid size-[34px] place-items-center rounded-full text-[13px]",
                  iso === today ? "bg-blue-600 font-semibold text-white" : m?.has("holiday") ? "bg-violet-100 font-semibold text-violet-700" : weekend ? "text-rose-400" : "text-slate-700",
                )}
              >
                {d}
              </span>
              <span className="flex h-1.5 gap-0.5">
                {m?.has("birthday") ? <span className="size-1 rounded-full bg-pink-500" /> : null}
                {m?.has("event") ? <span className="size-1 rounded-full bg-sky-500" /> : null}
              </span>
            </span>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-pink-500" />Birthday</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-violet-300" />Holiday</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-sky-500" />Event</span>
      </div>
    </div>
  );
}
