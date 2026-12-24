/** Ready-written WhatsApp messages for the chat's quick buttons. Pure: no database, easy to test. */

const SLOT_HOURS = [10, 12, 15, 17];
const GAP_MS = 90 * 60_000;
const DUBAI_OFFSET_MS = 4 * 3_600_000; // Dubai has no daylight saving.

/** The next free viewing times: 10:00, 12:00, 15:00 or 17:00 Dubai time, at least 3 hours ahead, 90 minutes clear of anything already planned. */
export function viewingSlots(busy: Date[], now: Date = new Date(), count = 3): Date[] {
  const out: Date[] = [];
  const dubaiNow = new Date(now.getTime() + DUBAI_OFFSET_MS);
  for (let day = 0; day < 14 && out.length < count; day++) {
    for (const hour of SLOT_HOURS) {
      const t = new Date(Date.UTC(dubaiNow.getUTCFullYear(), dubaiNow.getUTCMonth(), dubaiNow.getUTCDate() + day, hour) - DUBAI_OFFSET_MS);
      if (t.getTime() < now.getTime() + 3 * 3_600_000) continue;
      if (busy.some((b) => Math.abs(b.getTime() - t.getTime()) < GAP_MS)) continue;
      // At most two slots on the same day, so the client gets a real choice.
      if (out.filter((o) => o.toDateString() === t.toDateString()).length >= 2) continue;
      out.push(t);
      if (out.length >= count) break;
    }
  }
  return out;
}

export type ClientLang = "en" | "ar";

function slotLabel(d: Date, lang: ClientLang) {
  return d.toLocaleString(lang === "ar" ? "ar-AE-u-nu-latn" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Dubai",
  });
}

/** "Caller +971…" and phone-number names are not real names. */
export function greetingName(fullName: string | null | undefined): string | null {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || /^caller$/i.test(first) || /^[+\d]/.test(first)) return null;
  return first;
}

export function slotsMessage(lang: ClientLang, name: string | null, slots: Date[]): string {
  const lines = slots.map((s) => `• ${slotLabel(s, lang)}`).join("\n");
  if (lang === "ar") return `${name ? `مرحباً ${name}، ` : "مرحباً، "}يسعدني ترتيب معاينة لك. هذه الأوقات متاحة:\n${lines}\nأي وقت يناسبك؟`;
  return `Hi${name ? ` ${name}` : ""}, I'd be happy to arrange a viewing. I'm free at:\n${lines}\nWhich time suits you best?`;
}

export type QuickListing = {
  reference: string;
  purpose: "sale" | "rent";
  title: string | null;
  typeLabel: string;
  bedrooms: number | null;
  sizeSqft: number | null;
  price: number;
  place: string;
  url: string | null;
};

export function listingMessage(lang: ClientLang, l: QuickListing): string {
  const n = (v: number) => v.toLocaleString("en-US");
  const beds =
    l.bedrooms === null ? null : l.bedrooms === 0 ? (lang === "ar" ? "استوديو" : "Studio") : lang === "ar" ? `${l.bedrooms} غرف نوم` : `${l.bedrooms} bedrooms`;
  const size = l.sizeSqft ? (lang === "ar" ? `${n(l.sizeSqft)} قدم مربع` : `${n(l.sizeSqft)} sq ft`) : null;
  const price = lang === "ar" ? `${n(l.price)} درهم${l.purpose === "rent" ? " سنوياً" : ""}` : `AED ${n(l.price)}${l.purpose === "rent" ? " a year" : ""}`;
  const head = l.title ?? `${l.typeLabel}${lang === "ar" ? " في " : " in "}${l.place}`;
  return [
    lang === "ar" ? `أعتقد أن هذا العقار قد يناسبك:` : "I think this one could suit you:",
    `*${head}*`,
    l.title ? l.place : null,
    [price, beds, size].filter(Boolean).join(" · "),
    `${lang === "ar" ? "المرجع" : "Ref"}: ${l.reference}`,
    l.url,
  ]
    .filter(Boolean)
    .join("\n");
}
