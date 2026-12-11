import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md";

export function buttonClass(variant: Variant = "primary", size: Size = "md") {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:cursor-not-allowed disabled:opacity-50",
    size === "sm" ? "h-8 px-3 text-sm" : "h-10 px-4 text-sm",
    variant === "primary" && "bg-teal-700 text-white hover:bg-teal-800",
    variant === "secondary" && "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
    variant === "danger" && "bg-red-600 text-white hover:bg-red-700",
    variant === "ghost" && "text-slate-700 hover:bg-slate-100",
  );
}

export function LinkButton({
  variant,
  size,
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link {...props} className={cn(buttonClass(variant, size), className)} />;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  badges,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  badges?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
          {badges}
        </div>
        {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({
  title,
  actions,
  children,
  className,
  id,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("rounded-lg border border-slate-200 bg-white shadow-sm", className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          {title ? <h2 className="text-base font-semibold text-slate-900">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      <div className="p-4">{children}</div>
    </section>
  );
}

export type Tone = "gray" | "green" | "amber" | "red" | "blue" | "teal";

export function Badge({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        tone === "gray" && "bg-slate-100 text-slate-700",
        tone === "green" && "bg-emerald-100 text-emerald-800",
        tone === "amber" && "bg-amber-100 text-amber-800",
        tone === "red" && "bg-red-100 text-red-800",
        tone === "blue" && "bg-sky-100 text-sky-800",
        tone === "teal" && "bg-teal-100 text-teal-800",
      )}
    >
      {children}
    </span>
  );
}

export function Alert({ tone = "red", children }: { tone?: "red" | "amber" | "green" | "blue"; children: ReactNode }) {
  return (
    <div
      role={tone === "red" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-3 py-2 text-sm",
        tone === "red" && "border-red-200 bg-red-50 text-red-800",
        tone === "amber" && "border-amber-200 bg-amber-50 text-amber-900",
        tone === "green" && "border-emerald-200 bg-emerald-50 text-emerald-800",
        tone === "blue" && "border-sky-200 bg-sky-50 text-sky-900",
      )}
    >
      {children}
    </div>
  );
}

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th className={cn("border-b border-slate-200 px-3 py-2 text-start text-xs font-semibold uppercase tracking-wide text-slate-500", className)}>
      {children}
    </th>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("border-b border-slate-100 px-3 py-2 align-top text-slate-800", className)}>{children}</td>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-slate-500">{children}</p>;
}

export function DescriptionList({ items }: { items: { label: ReactNode; value: ReactNode }[] }) {
  return (
    <div className="@container">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 @xs:grid-cols-2 @2xl:grid-cols-3">
        {items.map((item, i) => (
          <div key={i} className="min-w-0">
            <dt className="text-xs font-medium text-slate-500">{item.label}</dt>
            <dd className="mt-0.5 break-words text-sm text-slate-900">{item.value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Stat({ label, value, href, tone }: { label: ReactNode; value: ReactNode; href?: string; tone?: "red" | "amber" }) {
  const body = (
    <div
      className={cn(
        "rounded-lg border bg-white p-4 shadow-sm",
        tone === "red" ? "border-red-200" : tone === "amber" ? "border-amber-200" : "border-slate-200",
        href && "transition-colors hover:border-teal-400",
      )}
    >
      <div className="text-sm text-slate-600">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900">{value}</div>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function NoAccess({ message }: { message: string }) {
  return (
    <div className="mx-auto mt-16 max-w-md">
      <Alert tone="amber">{message}</Alert>
    </div>
  );
}

/** Small "Expired / Expires soon / Valid" badge for a date-only expiry. */
export function ExpiryBadge({
  expiry,
  today,
  labels,
  soonDays = 30,
}: {
  expiry: string | null;
  today: string;
  labels: { expired: string; expiresSoon: string; valid: string; missing: string };
  soonDays?: number;
}) {
  if (!expiry) return <Badge tone="gray">{labels.missing}</Badge>;
  if (expiry < today) return <Badge tone="red">{labels.expired}</Badge>;
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + soonDays);
  if (expiry <= soon.toISOString().slice(0, 10)) return <Badge tone="amber">{labels.expiresSoon}</Badge>;
  return <Badge tone="green">{labels.valid}</Badge>;
}
