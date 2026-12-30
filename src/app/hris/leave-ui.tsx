import Link from "next/link";
import { LEAVE_STATUS_LABEL, type Balance, type LeaveStatus } from "@/lib/hris/leave";
import { Avatar, Pill, cx, fmtDate, type Tone } from "./ui";

const STATUS_TONE: Record<LeaveStatus, Tone> = { pending: "amber", approved: "green", unpaid: "violet", rejected: "rose", cancelled: "slate" };

export function LeaveStatusPill({ status }: { status: LeaveStatus }) {
  return (
    <Pill tone={STATUS_TONE[status]} dot>
      {LEAVE_STATUS_LABEL[status]}
    </Pill>
  );
}

export function LeaveTypeTag({ name, color }: { name: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-700">
      <span className="size-2 rounded-full" style={{ background: color }} />
      {name}
    </span>
  );
}

export function dateRange(start: string, end: string) {
  if (start === end) return fmtDate(start);
  if (start.slice(0, 4) === end.slice(0, 4)) return `${fmtDate(start, { month: "short", day: "numeric" })} – ${fmtDate(end)}`;
  return `${fmtDate(start)} – ${fmtDate(end)}`;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** One card per paid leave type: days left of the year's allowance, with used and waiting. */
export function BalanceCards({ balances, compact }: { balances: Balance[]; compact?: boolean }) {
  const paid = balances.filter((b) => b.paid);
  return (
    <div className={cx("grid gap-3", compact ? "sm:grid-cols-3" : "sm:grid-cols-3")}>
      {paid.map((b) => {
        const pct = b.entitlement > 0 ? Math.min(100, ((b.used + b.pending) / b.entitlement) * 100) : 0;
        return (
          <div key={b.code} className={cx(compact ? "rounded-xl border border-slate-100 p-3.5" : "hr-card p-4")}>
            <div className="flex items-center justify-between gap-2">
              <LeaveTypeTag name={b.name} color={b.color} />
              {b.entitlement === 0 ? <span className="text-[11px] text-slate-400">Not yet</span> : null}
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {num(b.available ?? 0)}
              <span className="text-sm font-medium text-slate-400"> / {num(b.entitlement)} days left</span>
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: b.color }} />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {num(b.used)} used{b.pending ? ` · ${num(b.pending)} waiting` : ""}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function PersonCell({ first, last, color, sub, href }: { first: string; last: string | null; color: string | null; sub?: string | null; href?: string }) {
  const body = (
    <span className="flex items-center gap-2.5">
      <Avatar first={first} last={last} color={color} size="sm" />
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold text-slate-800">
          {first} {last}
        </span>
        {sub ? <span className="block truncate text-[11px] text-slate-400">{sub}</span> : null}
      </span>
    </span>
  );
  return href ? (
    <Link href={href} className="hover:opacity-80">
      {body}
    </Link>
  ) : (
    body
  );
}
