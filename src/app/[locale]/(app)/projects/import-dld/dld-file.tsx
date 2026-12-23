"use client";

import { useState } from "react";
import { parseCsv, toCsv } from "@/lib/csv";
import { DLD_COLUMN_NAMES } from "@/lib/dld-columns";

/**
 * Reads the DLD file in the browser and keeps only the columns the import uses, so a large register still fits in
 * one request. The trimmed CSV goes in the hidden `csv` field.
 */
export function DldFileField({ label, readingLabel, keptLabel, noColumnsLabel }: { label: string; readingLabel: string; keptLabel: string; noColumnsLabel: string }) {
  const [csv, setCsv] = useState("");
  const [note, setNote] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    setCsv("");
    if (!file) return setNote(null);
    setNote(readingLabel);
    const [header, ...rows] = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
    const keys = (header ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
    const keep = keys.map((k, i) => (DLD_COLUMN_NAMES.includes(k as never) ? i : -1)).filter((i) => i >= 0);
    if (!keys.some((k) => k.includes("project_name") || k === "english_name")) return setNote(noColumnsLabel);
    const trimmed = [keep.map((i) => keys[i]), ...rows.filter((r) => r.some((c) => c.trim())).map((r) => keep.map((i) => r[i] ?? ""))];
    setCsv(toCsv(trimmed));
    setNote(keptLabel.replace("{count}", String(trimmed.length - 1)));
  }

  return (
    <div className="space-y-1">
      <label className="block text-sm font-medium text-zinc-800" htmlFor="dld-file">
        {label}
      </label>
      <input id="dld-file" type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} className="block w-full text-sm" />
      <input type="hidden" name="csv" value={csv} />
      {note ? <p className="text-xs text-zinc-500">{note}</p> : null}
    </div>
  );
}
