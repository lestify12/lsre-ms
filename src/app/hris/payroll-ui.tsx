import type { PayLine } from "@/lib/hris/payroll";
import { MONTHS } from "./ui";

/** AED with fils: 12,345.50 */
export function money(v: number | string | null | undefined) {
  return (Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** Earnings or deductions with their total. */
export function LineList({ lines, total, tone, empty }: { lines: PayLine[]; total: number; tone: "plus" | "minus"; empty: string }) {
  return (
    <div className="text-[13px]">
      {lines.length === 0 ? <p className="py-2 text-slate-400">{empty}</p> : null}
      {lines.map((l, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-2">
          <span>
            <span className="text-slate-700">{l.label}</span>
            {l.detail ? <span className="block text-[11px] text-slate-400">{l.detail}</span> : null}
          </span>
          <span className="tabular-nums text-slate-800">{money(l.amount)}</span>
        </div>
      ))}
      <div className={`flex justify-between pt-2.5 font-semibold ${tone === "plus" ? "text-slate-900" : "text-rose-700"}`}>
        <span>{tone === "plus" ? "Gross pay" : "Total deductions"}</span>
        <span className="tabular-nums">
          {tone === "minus" && total > 0 ? "−" : ""}
          {money(total)}
        </span>
      </div>
    </div>
  );
}
