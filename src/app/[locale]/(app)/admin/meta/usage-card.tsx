import Link from "next/link";
import { Badge, Card, Empty, Table, Td, Th } from "@/components/ui";
import type { socialEn } from "@/i18n/social.en";
import { formatNumber } from "@/lib/format";
import type { WaUsage, WaUsageMonth } from "@/lib/services/social-funnel";

type Locale = Parameters<typeof formatNumber>[1];

/** Admin → Meta & WhatsApp: WhatsApp messages this month or last, and what Meta charges for them. */
export function UsageCard({ usage, month, locale, s }: { usage: WaUsage; month: WaUsageMonth; locale: Locale; s: typeof socialEn }) {
  const tag = locale === "ar" ? "ar-AE" : "en-AE";
  const money = (n: number) =>
    usage.meta?.currency
      ? new Intl.NumberFormat(tag, { style: "currency", currency: usage.meta.currency, maximumFractionDigits: 2 }).format(n)
      : formatNumber(n, locale);
  const range = new Intl.DateTimeFormat(tag, { month: "long", year: "numeric", timeZone: "Asia/Dubai" }).format(usage.from);
  const tab = (value: WaUsageMonth, label: string) => (
    <Link
      href={`?usage=${value}#wa-usage`}
      scroll={false}
      aria-current={month === value ? "page" : undefined}
      className={`rounded-md px-2.5 py-1 text-xs font-medium ${month === value ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100"}`}
    >
      {label}
    </Link>
  );
  const tiles: [string, string][] = [
    [s.usageReceived, formatNumber(usage.received, locale)],
    [s.usageReplies, formatNumber(usage.replies, locale)],
    [s.usageTemplates, formatNumber(usage.templates, locale)],
    [s.usageCost, usage.meta ? money(usage.meta.total) : "—"],
  ];

  return (
    <Card
      id="wa-usage"
      title={s.usageTitle}
      actions={
        <div className="flex gap-1 rounded-lg border border-zinc-200 p-0.5">
          {tab("this", s.usageThisMonth)}
          {tab("last", s.usageLastMonth)}
        </div>
      }
    >
      <p className="mb-4 text-sm text-zinc-500">{range}</p>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-zinc-200 bg-zinc-200 md:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="bg-white p-3">
            <dt className="text-xs font-medium text-zinc-500">{label}</dt>
            <dd className="mt-1 text-xl font-semibold text-zinc-900 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {usage.failed ? <p className="mt-2 text-xs text-zinc-500">{s.usageFailed.replace("{count}", formatNumber(usage.failed, locale))}</p> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold text-zinc-900">{s.usageByCategory}</h3>
          {usage.metaError ? (
            <p className="text-sm text-red-700">
              {s.usageMetaError}: {usage.metaError}
            </p>
          ) : !usage.meta?.rows.length ? (
            <Empty>{s.usageNoCharges}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{s.usageCategory}</Th>
                  <Th className="text-end">{s.usageMessages}</Th>
                  <Th className="text-end">{s.usageCost}</Th>
                </tr>
              </thead>
              <tbody>
                {usage.meta.rows.map((r) => (
                  <tr key={`${r.category}:${r.paid}`}>
                    <Td>
                      {s.usageCategories[r.category] ?? r.category.toLowerCase()}
                      <span className="mt-1 block w-fit sm:ms-2 sm:mt-0 sm:inline">
                        <Badge tone={r.paid ? "blue" : "green"}>{r.paid ? s.usagePaid : s.usageFree}</Badge>
                      </span>
                    </Td>
                    <Td className="text-end tabular-nums">{formatNumber(r.volume, locale)}</Td>
                    <Td className="text-end tabular-nums">{money(r.cost)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-zinc-900">{s.usageByAgent}</h3>
          {usage.byAgent.length === 0 ? (
            <Empty>{s.usageNoneSent}</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{s.usageAgent}</Th>
                  <Th className="text-end">{s.usageReplies}</Th>
                  <Th className="text-end">{s.usageTemplates}</Th>
                </tr>
              </thead>
              <tbody>
                {usage.byAgent.map((a) => (
                  <tr key={a.userId}>
                    <Td className="font-medium text-zinc-900">{a.name}</Td>
                    <Td className="text-end tabular-nums">{formatNumber(a.replies, locale)}</Td>
                    <Td className="text-end tabular-nums">{formatNumber(a.templates, locale)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </div>
      <p className="mt-4 text-xs text-zinc-500">{s.usageNote}</p>
    </Card>
  );
}
