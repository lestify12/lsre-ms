import { describe, expect, it } from "vitest";
import { csvCell, csvRecords, parseCsv, toCsv } from "@/lib/csv";

describe("csv", () => {
  it("quotes cells and neutralises spreadsheet formulas", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(1)")).toMatch(/^"?'=HYPERLINK/);
    expect(csvCell(null)).toBe("");
    expect(toCsv([["a", "b"]]).startsWith("﻿")).toBe(true);
  });

  it("parses quoted fields, CRLF, embedded newlines and a BOM", () => {
    const text = '﻿name,note\r\n"Smith, J","line 1\nline 2"\r\nAli,"he said ""yes"""\n';
    expect(parseCsv(text)).toEqual([
      ["name", "note"],
      ["Smith, J", "line 1\nline 2"],
      ["Ali", 'he said "yes"'],
    ]);
  });

  it("maps rows to records by lower-cased header and skips blank lines", () => {
    expect(csvRecords("Name,Phone\n\nA,1\n")).toEqual([{ name: "A", phone: "1" }]);
  });
});
