import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/en";
import type { SmsFlag, SmsFlagKind, SmsMessageRow, SmsThreadRow } from "@/lib/services/sms";
import { Badge, cn } from "./ui";

const TZ = "Asia/Dubai";

/** "Calls | Texts | Location | Guard" above the page title. Guard is for managers. */
export function CallsTextsSwitch({ current, locale, m, guard = false }: { current: "calls" | "texts" | "location" | "guard"; locale: Locale; m: Messages; guard?: boolean }) {
  const items = [
    ["calls", m.calls.callsTab, `/${locale}/calls`],
    ["texts", m.calls.textsTab, `/${locale}/calls/texts`],
    ["location", m.calls.locationTab, `/${locale}/calls/location`],
    ...(guard ? [["guard", m.calls.guardTab, `/${locale}/calls/guard`] as const] : []),
  ] as const;
  return (
    <nav className="mb-2 flex w-fit gap-0.5 rounded-lg bg-zinc-100 p-0.5 text-xs">
      {items.map(([key, label, href]) => (
        <Link
          key={key}
          href={href}
          aria-current={key === current ? "page" : undefined}
          className={cn("rounded-md px-3 py-1.5 font-medium", key === current ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-500 hover:text-zinc-900")}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function flagLabel(kind: SmsFlagKind, m: Messages) {
  const t = m.calls;
  return {
    private_deal: t.flagPrivateDeal,
    payment: t.flagPayment,
    complaint: t.flagComplaint,
    promise: t.flagPromise,
    pressure: t.flagPressure,
    sensitive_data: t.flagSensitiveData,
  }[kind];
}

/** The flags as red chips (one per kind). */
export function SmsFlagChips({ flags, m }: { flags: SmsFlag[]; m: Messages }) {
  const kinds = [...new Set(flags.map((f) => f.kind))];
  if (kinds.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {kinds.map((k) => (
        <Badge key={k} tone="red">
          {flagLabel(k, m)}
        </Badge>
      ))}
    </span>
  );
}

/** A thread's messages as chat bubbles: the client on one side, the agent on the other, with day headings. */
export function SmsBubbles({ messages, locale, m }: { messages: SmsMessageRow[]; locale: Locale; m: Messages }) {
  const loc = locale === "ar" ? "ar-AE" : "en-GB";
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
  const days = messages.map((msg) => day(msg.sentAt));
  return (
    <ol className="space-y-1.5">
      {messages.map((msg, i) => {
        const heading = i === 0 || days[i] !== days[i - 1];
        const out = msg.direction === "outbound";
        return (
          <li key={msg.id}>
            {heading ? (
              <div className="py-2 text-center text-[11px] font-medium text-zinc-500">
                {new Date(msg.sentAt).toLocaleDateString(loc, { timeZone: TZ, weekday: "short", day: "numeric", month: "short", year: "numeric" })}
              </div>
            ) : null}
            <div className={cn("flex", out ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap",
                  out ? "rounded-ee-md bg-brand-700 text-white" : "rounded-es-md bg-zinc-100 text-zinc-900",
                )}
              >
                <span className="sr-only">{out ? m.calls.textsYou : m.calls.textsClient}: </span>
                <bdi>{msg.body}</bdi>
                <div className={cn("mt-0.5 text-end text-[10px] tabular-nums", out ? "text-white/60" : "text-zinc-500")}>
                  {new Date(msg.sentAt).toLocaleTimeString(loc, { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** For the lead page: each agent's conversation with this client, its summary and flags, and a link to read it. */
export function LeadTexts({ threads, locale, m }: { threads: SmsThreadRow[]; locale: Locale; m: Messages }) {
  const t = m.calls;
  return (
    <ul className="divide-y divide-zinc-100">
      {threads.map((th) => (
        <li key={th.id} className="space-y-2 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-zinc-900">
              {th.agentName} · {(th.messageCount === 1 ? t.textsCountOne : t.textsCount.replace("{n}", String(th.messageCount)))}
            </span>
            <Link href={`/${locale}/calls/texts?t=${th.id}`} className="text-xs font-medium text-brand-700 hover:underline">
              {t.textsSeeAll}
            </Link>
          </div>
          {th.waiting || th.flags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {th.waiting ? <Badge tone="amber">{t.textsWaiting}</Badge> : null}
              <SmsFlagChips flags={th.flags} m={m} />
            </div>
          ) : null}
          <p className="whitespace-pre-line text-zinc-600">{th.summary ?? t.textsSummaryPending}</p>
        </li>
      ))}
    </ul>
  );
}
