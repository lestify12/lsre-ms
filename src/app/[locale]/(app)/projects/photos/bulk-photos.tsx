"use client";

import { unzipSync } from "fflate";
import { useMemo, useRef, useState } from "react";
import { uploadProjectPhotoAction } from "@/actions/projects";
import { SearchSelect } from "@/components/search-select";

export type PhotoProject = { id: string; name: string; developerName: string; hasCover: boolean };
export type BulkPhotoTexts = {
  choose: string;
  chooseFolder: string;
  drop: string;
  hint: string;
  reading: string;
  replace: string;
  upload: string;
  uploading: string;
  file: string;
  project: string;
  status: string;
  matched: string;
  noMatch: string;
  several: string;
  sameProject: string;
  hasPhoto: string;
  done: string;
  failed: string;
  clear: string;
  summary: string;
  pickProject: string;
};

type Row = { key: string; file: File; url: string; projectId: string | null; reason: "matched" | "noMatch" | "several"; state: "idle" | "uploading" | "done" | "failed"; error?: string };

const IMAGE = /\.(jpe?g|png|webp)$/i;
const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const MAX_FILES = 1500;

/** Lower case, no accents, "&" as "and", letters and digits only. */
const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");

/** The part of a file name that names the project: no folder, extension, "cover", or trailing copy numbers. */
/** Size words and other filler that sites and phones add at the end of a file name. */
const FILLER = new Set(["xs", "sm", "md", "lg", "xl", "xxl", "xxxl", "thumb", "thumbnail", "small", "medium", "large", "big", "full", "hd", "fhd", "uhd", "4k", "hq", "lq", "web", "min", "final", "copy", "edit", "edited", "img", "scaled", "resized", "compressed", "original", "orig"]);

/**
 * True for a trailing piece of a file name that is not part of the project's name: filler words, numbers,
 * and random codes such as "eEubS", "rXL5x" or "7hdk0" (letters mixed with digits, or capitals inside a word).
 */
function isNoise(token: string) {
  const t = token.toLowerCase();
  if (FILLER.has(t)) return true;
  if (/^\d+$/.test(t)) return true;
  if (/\d/.test(token) && /[a-z]/i.test(token) && !/^\d+(st|nd|rd|th|br|bed|beds)$/i.test(token)) return true;
  if (/[A-Z]/.test(token.slice(1)) && /[a-z]/.test(token) && token.length <= 8) return true;
  return false;
}

/** The name with trailing noise pieces removed one at a time: every shorter form to try, longest first. */
function trimmedForms(name: string): string[] {
  const parts = name.split(/[\s_.-]+/).filter(Boolean);
  const out: string[] = [];
  while (parts.length > 1 && isNoise(parts[parts.length - 1])) {
    parts.pop();
    out.push(parts.join(" "));
  }
  return out;
}

function baseName(path: string) {
  const file = path.split(/[\\/]/).pop() ?? path;
  return file
    .replace(/\.[^.]+$/, "")
    .replace(/[\s_-]*(cover|photo|image|render|main|hero)$/i, "")
    .replace(/[\s_-]*(\(\d+\)|\d{1,2})$/, "")
    .trim();
}
const folderName = (path: string) => {
  const parts = path.split(/[\\/]/);
  return parts.length > 1 ? parts[parts.length - 2] : "";
};

/** Resizes to at most 2000 px on the long side and saves as JPEG, so each photo stays well under the upload limit. */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.type === "image/jpeg" && file.size < 3_000_000) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
}

export function BulkPhotos({ projects, t }: { projects: PhotoProject[]; t: BulkPhotoTexts }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  const index = useMemo(() => {
    const byName = new Map<string, PhotoProject[]>();
    const byFull = new Map<string, PhotoProject>();
    for (const p of projects) {
      const n = norm(p.name);
      byName.set(n, [...(byName.get(n) ?? []), p]);
      const d = norm(p.developerName);
      byFull.set(d + n, p);
      byFull.set(n + d, p);
      byFull.set(n + "by" + d, p);
    }
    return { byName, byFull, byId: new Map(projects.map((p) => [p.id, p])) };
  }, [projects]);

  const options = useMemo(() => projects.map((p) => ({ value: p.id, label: p.name, hint: p.developerName })), [projects]);

  function match(path: string): Pick<Row, "projectId" | "reason"> {
    const base = baseName(path);
    const folder = folderName(path);
    for (const raw of [base, ...trimmedForms(base), folder, ...trimmedForms(folder)]) {
      const n = norm(raw);
      if (!n) continue;
      const full = index.byFull.get(n);
      if (full) return { projectId: full.id, reason: "matched" };
      const named = index.byName.get(n);
      if (named?.length === 1) return { projectId: named[0].id, reason: "matched" };
      if (named && named.length > 1) return { projectId: null, reason: "several" };
    }
    return { projectId: null, reason: "noMatch" };
  }

  async function add(list: FileList | File[] | null) {
    if (!list?.length) return;
    setNote(t.reading);
    const files: { path: string; file: File }[] = [];
    for (const f of Array.from(list)) {
      const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      if (/\.zip$/i.test(f.name)) {
        const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (e) => IMAGE.test(e.name) && !e.name.includes("__MACOSX/") });
        for (const [name, data] of Object.entries(entries)) {
          const ext = name.split(".").pop()!.toLowerCase();
          files.push({ path: name, file: new File([data as BlobPart], name.split("/").pop()!, { type: MIME[ext] }) });
        }
      } else if (IMAGE.test(f.name)) files.push({ path, file: f });
    }
    setRows((old) => {
      const next = [...old];
      for (const { path, file } of files.slice(0, Math.max(0, MAX_FILES - old.length)))
        next.push({ key: `${path}:${file.size}:${next.length}`, file, url: URL.createObjectURL(file), ...match(path), state: "idle" });
      return next;
    });
    setNote(null);
  }

  // A project gets the first file that names it; later files for the same project wait unless picked by hand.
  const firstFor = new Map<string, string>();
  for (const r of rows) if (r.projectId && !firstFor.has(r.projectId)) firstFor.set(r.projectId, r.key);
  const willUpload = (r: Row) => {
    if (!r.projectId || r.state === "done") return false;
    if (firstFor.get(r.projectId) !== r.key) return false;
    return replace || !index.byId.get(r.projectId)?.hasCover;
  };
  const queue = rows.filter(willUpload);
  const done = rows.filter((r) => r.state === "done").length;
  const failed = rows.filter((r) => r.state === "failed").length;

  async function uploadAll() {
    setBusy(true);
    const todo = rows.filter(willUpload).map((r) => r.key);
    const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const key = todo[i++];
        const row = rows.find((r) => r.key === key)!;
        set(key, { state: "uploading" });
        try {
          const fd = new FormData();
          fd.set("projectId", row.projectId!);
          fd.set("photo", await shrink(row.file));
          const res = await uploadProjectPhotoAction(fd);
          set(key, res.ok ? { state: "done" } : { state: "failed", error: res.error });
        } catch {
          set(key, { state: "failed", error: "unexpected" });
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setBusy(false);
  }

  function statusOf(r: Row) {
    if (r.state === "uploading") return <span className="text-zinc-500">{t.uploading}</span>;
    if (r.state === "done") return <span className="font-medium text-emerald-700">{t.done}</span>;
    if (r.state === "failed") return <span className="font-medium text-red-700">{`${t.failed}${r.error ? ` (${r.error})` : ""}`}</span>;
    if (!r.projectId) return <span className="text-amber-700">{r.reason === "several" ? t.several : t.noMatch}</span>;
    if (firstFor.get(r.projectId) !== r.key) return <span className="text-zinc-500">{t.sameProject}</span>;
    if (!replace && index.byId.get(r.projectId)?.hasCover) return <span className="text-zinc-500">{t.hasPhoto}</span>;
    return <span className="text-zinc-700">{t.matched}</span>;
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void add(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed p-6 text-center ${over ? "border-brand-600 bg-brand-50" : "border-zinc-300 bg-zinc-50"}`}
      >
        <p className="text-sm font-medium text-zinc-800">{t.drop}</p>
        <p className="mt-1 text-xs text-zinc-500">{t.hint}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => filesRef.current?.click()} className="h-9 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800">
            {t.choose}
          </button>
          <button type="button" onClick={() => folderRef.current?.click()} className="h-9 rounded-lg border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-800 hover:border-zinc-400">
            {t.chooseFolder}
          </button>
        </div>
        <input ref={filesRef} type="file" multiple accept="image/jpeg,image/png,image/webp,.zip" className="hidden" onChange={(e) => void add(e.target.files).then(() => (e.target.value = ""))} />
        <input
          ref={folderRef}
          type="file"
          multiple
          className="hidden"
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(e) => void add(e.target.files).then(() => (e.target.value = ""))}
        />
        {note ? <p className="mt-3 text-xs text-zinc-500">{note}</p> : null}
      </div>

      {rows.length ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-zinc-700">
              <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} disabled={busy} />
              {t.replace}
            </label>
            <div className="flex items-center gap-3">
              <span className="text-xs text-zinc-500">
                {t.summary.replace("{files}", String(rows.length)).replace("{ready}", String(queue.length)).replace("{done}", String(done)).replace("{failed}", String(failed))}
              </span>
              <button type="button" disabled={busy} onClick={() => setRows([])} className="h-9 rounded-lg border border-zinc-300 px-3 text-sm text-zinc-700 disabled:opacity-50">
                {t.clear}
              </button>
              <button type="button" disabled={busy || queue.length === 0} onClick={() => void uploadAll()} className="h-9 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white disabled:opacity-50">
                {busy ? t.uploading : `${t.upload} (${queue.length})`}
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead className="text-start text-xs text-zinc-500 [&_th]:bg-zinc-50 [&_th:first-child]:rounded-ss-xl [&_th:last-child]:rounded-se-xl">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{t.file}</th>
                  <th className="px-3 py-2 text-start font-medium">{t.project}</th>
                  <th className="px-3 py-2 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map((r) => {
                  const p = r.projectId ? index.byId.get(r.projectId) : null;
                  return (
                    <tr key={r.key}>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={r.url} alt="" className="h-10 w-14 shrink-0 rounded object-cover" />
                          <span className="truncate text-zinc-700" dir="ltr">
                            {r.file.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <SearchSelect
                          className="min-w-56"
                          options={options}
                          value={p?.id ?? ""}
                          placeholder={t.pickProject}
                          disabled={busy || r.state === "done"}
                          onChange={(v) => {
                            const pid = v || null;
                            setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, projectId: pid, reason: pid ? "matched" : "noMatch", state: "idle" } : x)));
                          }}
                        />
                      </td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap">{statusOf(r)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

