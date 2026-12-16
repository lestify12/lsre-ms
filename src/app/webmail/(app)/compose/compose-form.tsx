"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { discardDraftAction, saveDraftAction, sendAction, type ComposePayload } from "@/actions/webmail";
import { RichEditor } from "../editor";
import type { ComposeDefaults } from "@/lib/webmail/compose";
import { AddressInput } from "./address-input";

export type { ComposeDefaults } from "@/lib/webmail/compose";

/** All files together; the same limit the server keeps. */
const LIMIT = 20 * 1024 * 1024;
/** What one save or send may carry in its text (pasted pictures). */
const TEXT_LIMIT = 3.5 * 1024 * 1024;
const UNDO_SECONDS = 5;
const AUTOSAVE_MS = 3000;

const ERRORS: Record<string, string> = {
  recipients: "Add at least one email address in To.",
  too_large: "The attachments are too large: keep them under 20 MB in total, or send a link instead.",
  text_large: "The pictures in the text are too large. Attach them as files instead.",
  failed: "The email couldn't be sent. Check the addresses and try again.",
  auth: "The mail server didn't accept your password. Sign out and sign in again.",
  expired: "You were signed out. Copy your text, sign in again and send it.",
  uploading: "Wait for the attachments to finish uploading.",
};

type Upload = { id: string; name: string; size: number; token: string | null; status: "uploading" | "done" | "error" };
type Kept = { index: number; filename: string; size: number };

function sizeLabel(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function uploadFile(file: File): Promise<string> {
  const res = await fetch("/api/webmail/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, type: file.type, size: file.size }),
  });
  const target = (await res.json().catch(() => ({}))) as { direct?: boolean; url?: string; headers?: Record<string, string>; token?: string; error?: string };
  if (!res.ok) throw new Error(target.error ?? "failed");
  if (target.direct && target.url && target.token) {
    const put = await fetch(target.url, { method: "PUT", headers: target.headers, body: file });
    if (!put.ok) throw new Error("failed");
    return target.token;
  }
  const put = await fetch(`/api/webmail/upload?name=${encodeURIComponent(file.name)}`, {
    method: "PUT",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  const out = (await put.json().catch(() => ({}))) as { token?: string };
  if (!put.ok || !out.token) throw new Error("failed");
  return out.token;
}

const clockTime = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Inside a compose window: how the window hears about the email, and how it can close it (saving to Drafts). */
export type ComposeWindowLink = {
  /** closed: the window goes at once; `saving` settles when the copy is in Drafts (true) or couldn't be saved (false). */
  onDone: (how: "sent" | "closed" | "discarded", detail?: { saving: Promise<boolean> | null }) => void;
  onSubject: (subject: string) => void;
  /** The form hands over how to close it: saves to Drafts, and says whether it could (not while it is being sent). */
  register: (close: () => Promise<boolean>) => void;
};

export function ComposeForm({
  defaults,
  cancelHref = "",
  doneHref = "",
  win,
}: {
  defaults: ComposeDefaults;
  cancelHref?: string;
  doneHref?: string;
  win?: ComposeWindowLink;
}) {
  const router = useRouter();
  const editor = useRef<HTMLDivElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [to, setTo] = useState(defaults.to);
  const [cc, setCc] = useState(defaults.cc);
  const [bcc, setBcc] = useState(defaults.bcc);
  const [subject, setSubject] = useState(defaults.subject);
  const [showCc, setShowCc] = useState(Boolean(defaults.cc || defaults.bcc));
  const [kept, setKept] = useState<Kept[]>(defaults.source?.files ?? []);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(defaults.draftUid ? "Draft" : null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [sending, setSending] = useState(false);

  // Values the timers read, kept outside rendering.
  const draft = useRef({ uid: defaults.draftUid, source: defaults.source ? { folder: defaults.source.folder, uid: defaults.source.uid } : null });
  const dirty = useRef(false);
  const saving = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const live = useRef({ to, cc, bcc, subject, kept, uploads });
  useEffect(() => {
    live.current = { to, cc, bcc, subject, kept, uploads };
  });

  const total = kept.reduce((s, f) => s + f.size, 0) + uploads.filter((u) => u.status !== "error").reduce((s, u) => s + u.size, 0);
  const busy = uploads.some((u) => u.status === "uploading");

  /** html: the text taken before the window closed (the editor is gone by the time a waiting save runs). */
  function payload(html?: string): ComposePayload {
    const v = live.current;
    return {
      to: v.to,
      cc: v.cc,
      bcc: v.bcc,
      subject: v.subject,
      html: html ?? editor.current?.innerHTML ?? "",
      inReplyTo: defaults.inReplyTo,
      references: defaults.references,
      answered: defaults.answered,
      draftUid: draft.current.uid,
      source: draft.current.source ? { ...draft.current.source, keep: v.kept.map((f) => f.index) } : null,
      uploads: v.uploads.filter((u) => u.status === "done" && u.token).map((u) => u.token!),
    };
  }

  /** Saves what changed; true when a copy is in Drafts. */
  async function saveNow(html?: string): Promise<boolean> {
    if (saving.current) await saving.current;
    if (!dirty.current) return Boolean(draft.current.uid);
    dirty.current = false;
    const p = payload(html);
    if (p.html.length > TEXT_LIMIT) return false;
    const run = (async () => {
      setSaved("Saving…");
      const res = await saveDraftAction(p).catch(() => null);
      if (!res || !res.ok) {
        dirty.current = true;
        setSaved(res && !res.ok && res.error === "too_large" ? "Not saved: attachments too large" : "Not saved");
        return;
      }
      draft.current.uid = res.uid;
      if (res.uid && res.folder) {
        // The files now live in the draft.
        draft.current.source = { folder: res.folder, uid: res.uid };
        setKept(res.files);
        const sentTokens = new Set(p.uploads);
        setUploads((list) => list.filter((u) => !(u.token && sentTokens.has(u.token))));
      }
      setSaved(`Saved ${clockTime(new Date())}`);
    })();
    saving.current = run;
    await run;
    saving.current = null;
    return !dirty.current && Boolean(draft.current.uid);
  }

  function changed() {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveNow(), AUTOSAVE_MS);
  }

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || sendTimer.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function addFiles(files: File[]) {
    for (const file of files) {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      if (total + file.size > LIMIT) {
        setError("too_large");
        continue;
      }
      setUploads((list) => [...list, { id, name: file.name, size: file.size, token: null, status: "uploading" }]);
      uploadFile(file).then(
        (token) => {
          setUploads((list) => list.map((u) => (u.id === id ? { ...u, token, status: "done" } : u)));
          changed();
        },
        () => setUploads((list) => list.map((u) => (u.id === id ? { ...u, status: "error" } : u))),
      );
    }
  }

  async function sendNow() {
    if (timer.current) clearTimeout(timer.current);
    if (saving.current) await saving.current;
    setSending(true);
    const res = await sendAction(payload()).catch(() => ({ ok: false as const, error: "failed" as const }));
    if (res.ok) {
      dirty.current = false;
      if (win) win.onDone("sent");
      else router.push(doneHref);
      return;
    }
    setSending(false);
    setError(res.error);
  }

  function startSend() {
    setError(null);
    if (!to.trim() && !cc.trim() && !bcc.trim()) return setError("recipients");
    if (busy) return setError("uploading");
    if (total > LIMIT) return setError("too_large");
    if ((editor.current?.innerHTML.length ?? 0) > TEXT_LIMIT) return setError("text_large");
    let left = UNDO_SECONDS;
    setCountdown(left);
    sendTimer.current = setInterval(() => {
      left -= 1;
      if (left > 0) return setCountdown(left);
      if (sendTimer.current) clearInterval(sendTimer.current);
      sendTimer.current = null;
      setCountdown(null);
      void sendNow();
    }, 1000);
  }

  function undoSend() {
    if (sendTimer.current) clearInterval(sendTimer.current);
    sendTimer.current = null;
    setCountdown(null);
    editor.current?.focus();
  }

  async function discard() {
    if (!window.confirm("Discard this email?")) return;
    if (timer.current) clearTimeout(timer.current);
    if (saving.current) await saving.current;
    dirty.current = false;
    if (draft.current.uid) await discardDraftAction(draft.current.uid).catch(() => undefined);
    if (win) win.onDone("discarded");
    else router.push(cancelHref);
  }

  async function close() {
    if (timer.current) clearTimeout(timer.current);
    if (win) {
      // The window closes at once; the save to Drafts carries on behind it.
      const unsaved = dirty.current || Boolean(saving.current);
      win.onDone("closed", { saving: unsaved ? saveNow(editor.current?.innerHTML ?? "") : null });
      return;
    }
    await saveNow();
    router.push(cancelHref);
  }

  // The window's own × (and a third window pushing this one out) saves to Drafts through this.
  useEffect(() => {
    if (!win) return;
    win.register(async () => {
      if (sendTimer.current || sending) return false;
      await close();
      return true;
    });
  });

  const field = "block w-full min-w-0 bg-transparent py-2.5 text-sm outline-none placeholder:text-zinc-400";
  const locked = countdown !== null || sending;

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        startSend();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          if (!locked) startSend();
        }
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      {error ? (
        <div role="alert" className="mx-4 mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 md:mx-6">
          {ERRORS[error] ?? ERRORS.failed}
        </div>
      ) : null}

      <fieldset disabled={locked} className="divide-y divide-zinc-100 border-b border-zinc-200 px-4 md:px-6">
        <AddressInput label="To" value={to} onChange={(v) => (setTo(v), changed())} autoFocus={!defaults.to}>
          {!showCc ? (
            <button type="button" onClick={() => setShowCc(true)} className="shrink-0 text-sm text-zinc-500 hover:text-zinc-900">
              Cc/Bcc
            </button>
          ) : null}
        </AddressInput>
        {showCc ? (
          <>
            <AddressInput label="Cc" value={cc} onChange={(v) => (setCc(v), changed())} />
            <AddressInput label="Bcc" value={bcc} onChange={(v) => (setBcc(v), changed())} />
          </>
        ) : null}
        <label className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-sm text-zinc-500">Subject</span>
          <input name="subject" value={subject} onChange={(e) => (setSubject(e.target.value), win?.onSubject(e.target.value), changed())} className={field} />
        </label>
      </fieldset>

      <RichEditor
        initialHtml={defaults.html}
        editorRef={editor}
        onChange={changed}
        onFiles={addFiles}
        label="Message"
        grow
        minHeight="10rem"
        autoFocus={Boolean(defaults.to)}
        extraTools={
          <>
            <span className="mx-1 h-5 w-px bg-zinc-200" aria-hidden />
            <button
              type="button"
              title="Attach files"
              aria-label="Attach files"
              onClick={() => fileInput.current?.click()}
              className="grid size-8 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden>
                <path d="M21 11.5l-8.5 8.5a5 5 0 01-7-7L14 4.5a3.5 3.5 0 015 5L10.5 18a2 2 0 01-3-3L15 7.5" />
              </svg>
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                addFiles(Array.from(e.currentTarget.files ?? []));
                e.currentTarget.value = "";
              }}
            />
          </>
        }
      />

      {kept.length || uploads.length ? (
        <div className="border-t border-zinc-200 px-4 py-3 md:px-6">
          <ul className="flex flex-wrap gap-2">
            {kept.map((f) => (
              <FileChip key={`k${f.index}`} name={f.filename} detail={sizeLabel(f.size)} onRemove={locked ? undefined : () => (setKept((l) => l.filter((x) => x !== f)), changed())} />
            ))}
            {uploads.map((u) => (
              <FileChip
                key={u.id}
                name={u.name}
                detail={u.status === "uploading" ? "Uploading…" : u.status === "error" ? "Upload failed" : sizeLabel(u.size)}
                failed={u.status === "error"}
                onRemove={locked ? undefined : () => (setUploads((l) => l.filter((x) => x.id !== u.id)), changed())}
              />
            ))}
          </ul>
          <p className={total > LIMIT ? "mt-2 text-xs text-rose-700" : "mt-2 text-xs text-zinc-500"}>
            {sizeLabel(total)} of 20 MB. For bigger files, send a link.
          </p>
        </div>
      ) : null}

      </div>

      {/* Always at the bottom of the screen; never scrolls away. */}
      <div className="flex shrink-0 items-center gap-3 border-t border-zinc-200 bg-white px-4 pt-3 md:rounded-b-lg md:px-6" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        {countdown !== null ? (
          <>
            <span className="text-sm text-zinc-700" aria-live="polite">
              Sending in {countdown}…
            </span>
            <button type="button" onClick={undoSend} className="inline-flex h-10 items-center rounded-lg border border-zinc-300 px-4 text-sm font-medium hover:bg-zinc-50">
              Undo
            </button>
          </>
        ) : (
          <button
            type="submit"
            disabled={sending}
            title="Send (Ctrl+Enter)"
            className="inline-flex h-10 items-center rounded-lg bg-zinc-900 px-5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
          >
            {sending ? "Sending…" : "Send"}
          </button>
        )}
        <span className="min-w-0 truncate text-xs text-zinc-500" aria-live="polite">
          {saved}
        </span>
        <div className="ms-auto flex items-center gap-1">
          {win ? null : (
            <button type="button" onClick={close} disabled={locked} className="inline-flex h-10 items-center rounded-lg px-3 text-sm text-zinc-600 hover:bg-zinc-100 disabled:opacity-50">
              Close
            </button>
          )}
          <button
            type="button"
            onClick={discard}
            disabled={locked}
            aria-label="Discard"
            title="Discard"
            className="grid size-10 place-items-center rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-rose-700 disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden>
              <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 002 2h8a2 2 0 002-2l1-12M9 7V4h6v3" />
            </svg>
          </button>
        </div>
      </div>
    </form>
  );
}

function FileChip({ name, detail, failed, onRemove }: { name: string; detail: string; failed?: boolean; onRemove?: () => void }) {
  return (
    <li className={`flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${failed ? "border-rose-200 text-rose-700" : "border-zinc-200"}`}>
      <span className="truncate">{name}</span>
      <span className="shrink-0 text-xs text-zinc-500">{detail}</span>
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} className="-me-1 grid size-6 place-items-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900">
          ×
        </button>
      ) : null}
    </li>
  );
}
