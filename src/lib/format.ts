import { intlLocale, type Locale } from "@/i18n/config";

type NumLike = string | number | null | undefined;

const toNum = (value: NumLike): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

/** "AED 1,250,000" (no decimals unless the amount has fils, or `decimals` is set). */
export function formatAed(value: NumLike, locale: Locale, decimals?: number): string {
  const n = toNum(value);
  if (n === null) return "—";
  const digits = decimals ?? (Number.isInteger(n) ? 0 : 2);
  return new Intl.NumberFormat(intlLocale(locale), {
    style: "currency",
    currency: "AED",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** "AED 24.5M": short form for headline figures. */
export function formatAedCompact(value: NumLike, locale: Locale): string {
  const n = toNum(value);
  if (n === null) return "—";
  return new Intl.NumberFormat(intlLocale(locale), {
    style: "currency",
    currency: "AED",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(n);
}

export function formatNumber(value: NumLike, locale: Locale, maxDecimals = 2): string {
  const n = toNum(value);
  if (n === null) return "—";
  return new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: maxDecimals }).format(n);
}

export function formatPct(value: NumLike, locale: Locale): string {
  const n = toNum(value);
  return n === null ? "—" : `${formatNumber(n, locale)}%`;
}

/** Formats a date-only value ('YYYY-MM-DD') without timezone shifts. */
export function formatDay(value: string | null | undefined, locale: Locale): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${value.slice(0, 10)}T00:00:00Z`),
  );
}

/** Formats a timestamp in Dubai time. */
export function formatDateTime(value: Date | string | null | undefined, locale: Locale): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dubai",
  }).format(typeof value === "string" ? new Date(value) : value);
}

/** Today's date in Dubai as 'YYYY-MM-DD'. */
export function todayInDubai(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(now);
}

/** "14:30" in Dubai time. */
export function formatTime(value: Date | string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Dubai" }).format(
    typeof value === "string" ? new Date(value) : value,
  );
}

/** Adds days to a 'YYYY-MM-DD' date. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Adds calendar months to a 'YYYY-MM-DD' date, clamping to the month's last day. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}
