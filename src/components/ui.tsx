import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md";

export function buttonClass(variant: Variant = "primary", size: Size = "md") {
  return cn(
    "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-500 disabled:cursor-not-allowed disabled:opacity-50",
    size === "sm" ? "h-8 px-3 text-sm" : "h-10 px-4 text-sm",
    variant === "primary" && "bg-zinc-900 text-white shadow-sm hover:bg-black",
    variant === "secondary" && "border border-zinc-200 bg-white text-zinc-800 shadow-xs hover:bg-zinc-50",
    variant === "danger" && "bg-red-600 text-white shadow-sm hover:bg-red-700",
    variant === "ghost" && "text-zinc-700 hover:bg-zinc-100",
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
  breadcrumbs,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  badges?: ReactNode;
  /** Trail above the title, e.g. Developers → Binghatti; items with an href are links. */
  breadcrumbs?: { label: ReactNode; href?: string }[];
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {breadcrumbs?.length ? (
          <nav aria-label="Breadcrumb" className="mb-1.5">
            <ol className="flex flex-wrap items-center gap-1.5 text-sm text-zinc-500">
              {breadcrumbs.map((b, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  {i > 0 ? (
                    <span aria-hidden className="text-zinc-300 rtl:rotate-180">
                      →
                    </span>
                  ) : null}
                  {b.href ? (
                    <a href={b.href} className="font-medium text-brand-700 hover:underline">
                      {b.label}
                    </a>
                  ) : (
                    <span aria-current="page" className="text-zinc-700">
                      {b.label}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 lg:text-[1.75rem]">{title}</h1>
          {badges}
        </div>
        {subtitle ? <p className="mt-1 text-sm text-zinc-500">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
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
    <section id={id} data-card className={cn("rounded-xl border border-zinc-200 bg-white", className)}>
      {title || actions ? (
        <div data-card-head className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
          {title ? <h2 className="text-[0.9375rem] font-semibold text-zinc-900">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      <div data-card-body className="p-4">{children}</div>
    </section>
  );
}

export type Tone = "gray" | "green" | "amber" | "red" | "blue" | "teal";

export function Badge({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        tone === "gray" && "bg-zinc-50 text-zinc-600 ring-zinc-200",
        tone === "green" && "bg-emerald-50 text-emerald-700 ring-emerald-200",
        tone === "amber" && "bg-amber-50 text-amber-700 ring-amber-200",
        tone === "red" && "bg-rose-50 text-rose-700 ring-rose-200",
        tone === "blue" && "bg-sky-50 text-sky-700 ring-sky-200",
        tone === "teal" && "bg-violet-50 text-violet-700 ring-violet-200",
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
        "rounded-lg border px-3 py-2 text-sm",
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
    <th className={cn("border-b border-zinc-200 bg-zinc-50/60 px-3 py-2 text-start text-xs font-medium text-zinc-500", className)}>
      {children}
    </th>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("border-b border-zinc-100 px-3 py-2 align-top text-zinc-800", className)}>{children}</td>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-zinc-500">{children}</p>;
}

export function DescriptionList({ items }: { items: { label: ReactNode; value: ReactNode }[] }) {
  return (
    <div className="@container">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 @xs:grid-cols-2 @2xl:grid-cols-3">
        {items.map((item, i) => (
          <div key={i} className="min-w-0">
            <dt className="text-xs font-medium text-zinc-500">{item.label}</dt>
            <dd className="mt-0.5 break-words text-sm text-zinc-900">{item.value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Stat({
  label,
  value,
  href,
  tone,
  delta,
  note,
}: {
  label: ReactNode;
  value: ReactNode;
  href?: string;
  tone?: "red" | "amber";
  /** Change against the previous period, e.g. "+12% vs last month". */
  delta?: { text: ReactNode; direction: "up" | "down" | "flat" };
  /** Small grey line under the value. */
  note?: ReactNode;
}) {
  const body = (
    <div
      className={cn(
        "flex h-full flex-col rounded-xl border bg-white p-4",
        tone === "red" ? "border-rose-200" : tone === "amber" ? "border-amber-200" : "border-zinc-200",
        href && "transition-colors hover:border-zinc-400",
      )}
    >
      {/* Room for two lines of label in every tile, so values line up across a row even when a label wraps. */}
      <div className="line-clamp-2 min-h-8 text-xs leading-4 text-zinc-500">{label}</div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900 tabular-nums">{value}</div>
      {delta ? <Delta {...delta} /> : null}
      {note ? <div className="mt-1.5 text-xs text-zinc-500">{note}</div> : null}
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full">
      {body}
    </Link>
  ) : (
    body
  );
}

export function Delta({ text, direction }: { text: ReactNode; direction: "up" | "down" | "flat" }) {
  return (
    <div className="mt-1.5 flex items-center gap-1 text-xs text-zinc-500">
      <span
        aria-hidden
        className={cn(
          "font-semibold",
          direction === "up" && "text-emerald-600",
          direction === "down" && "text-rose-600",
          direction === "flat" && "text-zinc-400",
        )}
      >
        {direction === "up" ? "↑" : direction === "down" ? "↓" : "→"}
      </span>
      {text}
    </div>
  );
}

/** A titled group of stats on a light panel, as in a KPI header. */
export function StatGroup({ title, hint, children, className }: { title: ReactNode; hint?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col rounded-2xl border border-zinc-200 bg-zinc-50 p-1.5", className)}>
      <div className="flex items-center justify-between px-2.5 pt-1.5 pb-2.5">
        <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
        {hint ? (
          <span title={hint} aria-label={hint} className="grid size-4 place-items-center rounded-full border border-zinc-300 text-[0.625rem] text-zinc-400">
            i
          </span>
        ) : null}
      </div>
      <div className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-1.5">{children}</div>
    </section>
  );
}

/** Round initials badge for a person. */
export function Avatar({ name, size = "sm", className }: { name: string; size?: "sm" | "lg"; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span
      title={name}
      className={cn(
        "inline-grid shrink-0 place-items-center bg-zinc-100 font-semibold text-zinc-700 ring-2 ring-white",
        size === "lg" ? "size-10 rounded-full text-sm" : "size-6 rounded-md text-[0.6875rem]",
        className,
      )}
    >
      {initials}
    </span>
  );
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
