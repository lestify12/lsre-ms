import { describe, expect, it } from "vitest";
import { parseInvite } from "@/lib/webmail/ics";
import { editableHtml } from "@/lib/webmail/render";
import { cleanEmailHtml, parseAddressList } from "@/lib/webmail/settings";

describe("parseInvite", () => {
  it("reads a meeting with a time zone, folded lines and escapes", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "METHOD:REQUEST",
      "BEGIN:VEVENT",
      "SUMMARY:Viewing\\, Marina Gate",
      " 2",
      "DTSTART;TZID=Asia/Dubai:20261216T100000",
      "DTEND;TZID=Asia/Dubai:20261216T110000",
      "LOCATION:Dubai Marina",
      'ORGANIZER;CN="Sara Khan":mailto:sara@example.com',
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const e = parseInvite(ics)!;
    expect(e.method).toBe("REQUEST");
    expect(e.summary).toBe("Viewing, Marina Gate2");
    expect(e.start).toBe("2026-12-16T06:00:00.000Z");
    expect(e.end).toBe("2026-12-16T07:00:00.000Z");
    expect(e.location).toBe("Dubai Marina");
    expect(e.organizer).toContain("Sara Khan");
    expect(e.allDay).toBe(false);
  });

  it("reads all-day and UTC dates, and refuses text without an event", () => {
    const allDay = parseInvite("BEGIN:VEVENT\nSUMMARY:Holiday\nDTSTART;VALUE=DATE:20261202\nEND:VEVENT")!;
    expect(allDay.allDay).toBe(true);
    expect(allDay.start).toBe("2026-12-02");
    const utc = parseInvite("BEGIN:VEVENT\nDTSTART:20261216T100000Z\nEND:VEVENT")!;
    expect(utc.start).toBe("2026-12-16T10:00:00.000Z");
    expect(parseInvite("hello")).toBeNull();
  });
});

describe("parseAddressList", () => {
  it("splits names and addresses, skipping bad ones", () => {
    expect(parseAddressList('"Khan, Sara" <Sara@Example.com>; bob@x.ae, not-an-address,')).toEqual([
      { name: "Khan, Sara", address: "sara@example.com" },
      { name: "", address: "bob@x.ae" },
    ]);
  });
});

describe("cleanEmailHtml", () => {
  it("keeps formatting and pasted pictures but removes anything that runs", () => {
    const out = cleanEmailHtml(
      '<p onclick="x()"><b>Hi</b> <a href="javascript:alert(1)">x</a><script>alert(1)</script><img src="data:image/png;base64,AAAA"><img src="data:text/html;base64,AAAA"></p>',
    );
    expect(out).toContain("<b>Hi</b>");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("script");
    expect(out).not.toContain("javascript:");
    expect(out).toContain('src="data:image/png;base64,AAAA"');
    expect(out).not.toContain("data:text/html");
  });
});

describe("editableHtml", () => {
  it("drops styles, remote pictures and positioning; fills in pictures sent inside the email", () => {
    const out = editableHtml(
      '<style>body{color:red}</style><div style="position:fixed;top:0">x</div><img src="https://track.example/p.gif"><img src="cid:logo">',
      { logo: "data:image/png;base64,AAAA" },
    );
    expect(out).not.toContain("<style");
    expect(out).not.toContain("track.example");
    expect(out).not.toContain("position:fixed");
    expect(out).toContain('src="data:image/png;base64,AAAA"');
  });
});
