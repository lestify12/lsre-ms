import Link from "next/link";
import type { ReactNode } from "react";
import { HR_ROLE_LABEL, STATUS_LABEL, type EmployeeStatus, type HrRole } from "@/lib/hris/rules";
import { HrIcon, type HrIconName } from "./icons";

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function aed(value: string | number | null | undefined) {
  return new Intl.NumberFormat("en-AE", { style: "currency", currency: "AED", maximumFractionDigits: 0 }).format(Number(value) || 0);
}

/** 2026-12-30 → "Dec 30, 2026". */
export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) {
  if (!iso) return "—";
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

export function initials(first: string, last?: string | null) {
  return `${first?.[0] ?? ""}${last?.[0] ?? ""}`.toUpperCase() || "?";
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("hr-card", className)}>{children}</section>;
}

export function CardTitle({ children, aside, icon }: { children: ReactNode; aside?: ReactNode; icon?: HrIconName }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
        {icon ? <HrIcon name={icon} className="size-4 text-slate-400" /> : null}
        {children}
      </h2>
      {aside}
    </div>
  );
}

const TONES = {
  blue: "bg-blue-50 text-blue-600",
  green: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  rose: "bg-rose-50 text-rose-600",
  violet: "bg-violet-50 text-violet-600",
  sky: "bg-sky-50 text-sky-600",
  slate: "bg-slate-100 text-slate-600",
} as const;
export type Tone = keyof typeof TONES;

export function StatCard({ label, value, icon, tone = "blue", href }: { label: string; value: ReactNode; icon: HrIconName; tone?: Tone; href?: string }) {
  const body = (
    <div className="flex items-start justify-between gap-3 p-4">
      <div>
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className={cx("mt-1 text-2xl font-bold", tone === "amber" ? "text-amber-600" : tone === "green" ? "text-emerald-600" : tone === "rose" ? "text-rose-600" : "text-slate-900")}>{value}</p>
      </div>
      <span className={cx("grid size-10 place-items-center rounded-xl", TONES[tone])}>
        <HrIcon name={icon} />
      </span>
    </div>
  );
  return <div className="hr-card">{href ? <Link href={href} className="block rounded-[1.25rem] transition hover:bg-slate-50/60">{body}</Link> : body}</div>;
}

export function Avatar({ first, last, color, size = "md" }: { first: string; last?: string | null; color?: string | null; size?: "sm" | "md" | "lg" | "xl" }) {
  const dims = { sm: "size-8 text-[11px]", md: "size-10 text-xs", lg: "size-16 text-lg", xl: "size-24 text-2xl" }[size];
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-full font-bold text-white", dims)} style={{ background: color ?? "#1f3a5f" }} aria-hidden>
      {initials(first, last)}
    </span>
  );
}

export function Pill({ children, tone = "slate", dot }: { children: ReactNode; tone?: Tone; dot?: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold", TONES[tone])}>
      {dot ? <span className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<EmployeeStatus, Tone> = { active: "green", probation: "amber", on_leave: "sky", terminated: "rose" };
export function StatusPill({ status }: { status: EmployeeStatus }) {
  return (
    <Pill tone={STATUS_TONE[status]} dot>
      {STATUS_LABEL[status]}
    </Pill>
  );
}

const ROLE_TONE: Record<HrRole, Tone> = { employee: "slate", hr: "rose", finance: "green", director: "violet", it_head: "blue" };
export function RolePill({ role }: { role: HrRole }) {
  return <Pill tone={ROLE_TONE[role]}>{HR_ROLE_LABEL[role]}</Pill>;
}

export function DeptPill({ name, color }: { name: string | null; color: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <span className="size-2 rounded-full" style={{ background: color ?? "#94a3b8" }} />
      {name ?? "Unassigned"}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-400">{children}</p>;
}

export function NoAccess() {
  return (
    <Card className="mx-auto max-w-md p-8 text-center">
      <p className="text-lg font-semibold text-slate-900">No access</p>
      <p className="mt-1 text-sm text-slate-500">This page is for HR and management.</p>
    </Card>
  );
}

export const primaryButton =
  "hr-gradient inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60";
export const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50";
