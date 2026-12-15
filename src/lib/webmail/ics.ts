/** Reads the meeting out of a calendar invite (.ics), enough to show it as a card above the email. */

export type CalendarEvent = {
  method: string | null;
  summary: string;
  start: string | null;
  end: string | null;
  allDay: boolean;
  location: string;
  organizer: string;
  description: string;
};

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function unescape(value: string): string {
  return value.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
}

/** 20261216T100000Z, 20261216T100000 (with a TZID: shown as written, read as Dubai time) or 20261216. */
function parseDate(value: string, params: string): { iso: string | null; allDay: boolean } {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return { iso: null, allDay: false };
  const [, y, mo, d, h, mi, sec, z] = m;
  if (!h) return { iso: `${y}-${mo}-${d}`, allDay: true };
  if (z) return { iso: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +(sec ?? 0))).toISOString(), allDay: false };
  // Local time: use the zone's offset where known, Dubai otherwise.
  const tz = /TZID=([^;:]+)/i.exec(params)?.[1] ?? "Asia/Dubai";
  const guess = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(sec ?? 0));
  let offsetMinutes = 240;
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz.replace(/"/g, ""), timeZoneName: "longOffset" }).formatToParts(new Date(guess));
    const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
    const off = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
    offsetMinutes = off ? (off[1] === "-" ? -1 : 1) * (+off[2] * 60 + +(off[3] ?? 0)) : 0;
  } catch {
    // unknown zone name: Dubai
  }
  return { iso: new Date(guess - offsetMinutes * 60_000).toISOString(), allDay: false };
}

export function parseInvite(ics: string): CalendarEvent | null {
  const lines = unfold(ics);
  let method: string | null = null;
  let inEvent = false;
  const ev: CalendarEvent = { method: null, summary: "", start: null, end: null, allDay: false, location: "", organizer: "", description: "" };
  let found = false;
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const [name, ...rest] = head.split(";");
    const params = rest.join(";");
    const key = name.toUpperCase();
    if (key === "METHOD" && !inEvent) method = value.trim().toUpperCase();
    if (key === "BEGIN" && value.trim().toUpperCase() === "VEVENT") {
      if (found) break; // first event only
      inEvent = true;
      found = true;
      continue;
    }
    if (key === "END" && value.trim().toUpperCase() === "VEVENT") inEvent = false;
    if (!inEvent) continue;
    if (key === "SUMMARY") ev.summary = unescape(value);
    else if (key === "LOCATION") ev.location = unescape(value);
    else if (key === "DESCRIPTION") ev.description = unescape(value).slice(0, 500);
    else if (key === "ORGANIZER") {
      const cn = /CN=("?)([^";:]+)\1/i.exec(params)?.[2];
      const mail = value.replace(/^mailto:/i, "").trim();
      ev.organizer = cn ? `${cn} <${mail}>` : mail;
    } else if (key === "DTSTART") {
      const d = parseDate(value, params);
      ev.start = d.iso;
      ev.allDay = d.allDay;
    } else if (key === "DTEND") ev.end = parseDate(value, params).iso;
  }
  if (!found) return null;
  ev.method = method;
  return ev;
}
