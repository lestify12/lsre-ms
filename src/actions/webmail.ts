"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { mailLogin } from "@/lib/webmail/login";
import {
  changeMessages,
  createFolder,
  deleteFolder,
  discardDraft,
  emptyFolder,
  FolderNameError,
  getMessageFiles,
  MailAuthError,
  renameFolder,
  saveDraft,
  sendMessage,
  type Change,
} from "@/lib/webmail/mailbox";
import { cleanEmailHtml, parseAddressList, rememberRecipients, saveMailSettings } from "@/lib/webmail/settings";
import { loadMailUploads, MAIL_ATTACHMENT_LIMIT, removeMailUploads } from "@/lib/webmail/uploads";
import { refreshPushPassword } from "@/lib/webmail/push";
import { startCompose, type ComposeDefaults, type ComposeRequest } from "@/lib/webmail/compose";
import { endMailSession, getMailSession, mailBase, startMailSession, switchMailSession, type MailSession } from "@/lib/webmail/session";

function str(formData: FormData, name: string, max = 500): string {
  return String(formData.get(name) ?? "").slice(0, max);
}

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}

export async function mailLoginAction(formData: FormData) {
  const base = await mailBase();
  const email = str(formData, "email", 200);
  const result = await mailLogin(email, str(formData, "password", 500), await clientIp());
  const adding = formData.get("add") === "1" ? "&add=1" : "";
  if (!result.ok) redirect(`${base}/login?error=${result.reason}&email=${encodeURIComponent(email.trim().toLowerCase())}${adding}`);
  const user = await getDb().selectFrom("users").select("fullName").where("email", "=", result.email).executeTakeFirst();
  await startMailSession({ email: result.email, password: str(formData, "password", 500), name: user?.fullName ?? "" }, formData.get("remember") === "1");
  await refreshPushPassword(result.email, str(formData, "password", 500)).catch(() => undefined);
  redirect(`${base}/INBOX`);
}

/** Signs out the mailbox in use (or every mailbox on this browser); carries on in another one if still signed in. */
export async function mailLogoutAction(all = false) {
  const next = await endMailSession(all);
  redirect(`${await mailBase()}${next ? "/INBOX" : "/login"}`);
}

/** Switches to another mailbox signed in on this browser. The page then reloads in that mailbox. */
export async function switchMailAccountAction(email: string): Promise<{ ok: boolean }> {
  return { ok: await switchMailSession(String(email).slice(0, 200)) };
}

export type MessageOp = "trash" | "junk" | "inbox" | "archive" | "read" | "unread" | "flag" | "unflag" | "move";
type Fail = { ok: false; error: "expired" | "failed" | "bad_name" | "exists" | "too_large" | "recipients" | "auth" };
export type MessageOpResult = { ok: true } | Fail;

async function run<T>(fn: (session: MailSession) => Promise<T>): Promise<{ ok: true; value: T } | Fail> {
  const session = await getMailSession();
  if (!session) return { ok: false, error: "expired" };
  try {
    return { ok: true, value: await fn(session) };
  } catch (err) {
    if (err instanceof MailAuthError) return { ok: false, error: "expired" };
    if (err instanceof FolderNameError) return { ok: false, error: err.message === "exists" ? "exists" : "bad_name" };
    console.error("webmail action failed", err instanceof Error ? err.message : "");
    return { ok: false, error: "failed" };
  }
}

const strip = <T,>(r: { ok: true; value: T } | Fail): MessageOpResult => (r.ok ? { ok: true } : r);

/**
 * Buttons on one or more emails (list, selection bar, reading pane): delete, junk, not junk, archive,
 * read/unread, flag, move to a folder (`target`).
 */
export async function messageOpAction(folder: string, uids: number | number[], op: MessageOp, target?: string): Promise<MessageOpResult> {
  const list = (Array.isArray(uids) ? uids : [uids]).filter((u) => Number.isInteger(u) && u > 0).slice(0, 500);
  if (typeof folder !== "string" || !folder || !list.length) return { ok: false, error: "failed" };
  const change: Change =
    op === "read" || op === "unread"
      ? { seen: op === "read" }
      : op === "flag" || op === "unflag"
        ? { flagged: op === "flag" }
        : op === "move"
          ? { move: { path: String(target ?? "") } }
          : { move: op };
  if (op === "move" && !target) return { ok: false, error: "failed" };
  return strip(await run((s) => changeMessages(s, folder, list, change)));
}

export async function emptyFolderAction(folder: string): Promise<MessageOpResult> {
  return strip(await run((s) => emptyFolder(s, String(folder))));
}

export async function createFolderAction(name: string): Promise<{ ok: true; path: string } | Fail> {
  const r = await run((s) => createFolder(s, String(name)));
  return r.ok ? { ok: true, path: r.value } : r;
}

export async function renameFolderAction(path: string, name: string): Promise<{ ok: true; path: string } | Fail> {
  const r = await run((s) => renameFolder(s, String(path), String(name)));
  return r.ok ? { ok: true, path: r.value } : r;
}

export async function deleteFolderAction(path: string): Promise<MessageOpResult> {
  return strip(await run((s) => deleteFolder(s, String(path))));
}

export async function saveSignatureAction(signatureHtml: string): Promise<MessageOpResult> {
  return strip(await run((s) => saveMailSettings(s.email, { signatureHtml: String(signatureHtml ?? "") })));
}

// ---- Writing ---------------------------------------------------------------------------------------------------

export type ComposePayload = {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  html: string;
  inReplyTo: string;
  references: string;
  /** The email being answered, flagged as answered once sent. */
  answered: { folder: string; uid: number } | null;
  /** The saved draft this email replaces. */
  draftUid: number | null;
  /** Files carried over from another email (forwarding, or the draft being edited): its numbers of the files kept. */
  source: { folder: string; uid: number; keep: number[] } | null;
  /** Files uploaded for this email (tokens from the upload route). */
  uploads: string[];
};

async function outgoing(session: MailSession, p: ComposePayload) {
  const s = (v: unknown, max: number) => String(v ?? "").slice(0, max);
  const keep = new Set((p.source?.keep ?? []).map(Number));
  // Only read the earlier copy when it has files to carry over.
  const carried = p.source && keep.size ? await getMessageFiles(session, s(p.source.folder, 500), Number(p.source.uid)) : [];
  const kept = carried.filter((_f, i) => keep.has(i));
  const uploaded = await loadMailUploads(session.email, (p.uploads ?? []).map(String));
  const total = [...kept, ...uploaded].reduce((sum, f) => sum + f.content.length, 0);
  if (total > MAIL_ATTACHMENT_LIMIT) throw new TooLargeError();
  return {
    to: s(p.to, 4000).trim(),
    cc: s(p.cc, 4000).trim(),
    bcc: s(p.bcc, 4000).trim(),
    subject: s(p.subject, 500),
    html: cleanEmailHtml(s(p.html, 3_000_000)),
    inReplyTo: s(p.inReplyTo, 1000) || null,
    references: s(p.references, 8000).split(/\s+/).filter(Boolean),
    attachments: [
      ...kept,
      ...uploaded.map((f) => ({ filename: f.filename, contentType: f.contentType, content: f.content })),
    ],
    draftUid: Number.isInteger(Number(p.draftUid)) && Number(p.draftUid) > 0 ? Number(p.draftUid) : null,
  };
}

class TooLargeError extends Error {}

export type DraftResult = { ok: true; uid: number | null; files: { index: number; filename: string; size: number }[]; folder: string | null } | Fail;

/** Saves what is being written into Drafts (replacing the previous copy); the files then live in the draft. */
export async function saveDraftAction(p: ComposePayload): Promise<DraftResult> {
  const session = await getMailSession();
  if (!session) return { ok: false, error: "expired" };
  try {
    const mail = await outgoing(session, p);
    const { uid, folder } = await saveDraft(session, mail);
    await removeMailUploads(session.email, p.uploads ?? []);
    // The new copy holds exactly the files just sent, in this order: no need to read it back.
    const files = uid && folder ? mail.attachments.map((f, index) => ({ index, filename: f.filename, size: f.content.length })) : [];
    return { ok: true, uid, files, folder };
  } catch (err) {
    if (err instanceof MailAuthError) return { ok: false, error: "expired" };
    if (err instanceof TooLargeError) return { ok: false, error: "too_large" };
    console.error("webmail draft failed", err instanceof Error ? err.message : "");
    return { ok: false, error: "failed" };
  }
}

/** The starting point of a compose window opened inside the app (new, reply, forward or a draft). */
export async function startComposeAction(req: ComposeRequest): Promise<{ ok: true; title: string; defaults: ComposeDefaults } | Fail> {
  const clean: ComposeRequest = {};
  for (const k of ["mode", "f", "u", "draft", "to"] as const) if (typeof req?.[k] === "string") clean[k] = req[k]!.slice(0, 1000);
  const r = await run((s) => startCompose(s, clean));
  return r.ok ? { ok: true, title: r.value.title, defaults: r.value.defaults } : r;
}

export async function discardDraftAction(uid: number): Promise<MessageOpResult> {
  if (!Number.isInteger(uid) || uid <= 0) return { ok: true };
  return strip(await run((s) => discardDraft(s, uid)));
}

export async function sendAction(p: ComposePayload): Promise<MessageOpResult> {
  const session = await getMailSession();
  if (!session) return { ok: false, error: "expired" };
  const all = [p.to, p.cc, p.bcc].join(",");
  if (!parseAddressList(String(p.to ?? "")).length && !parseAddressList(all).length) return { ok: false, error: "recipients" };
  try {
    const mail = await outgoing(session, p);
    const answeredUid = Number(p.answered?.uid);
    await sendMessage(session, {
      ...mail,
      answered: p.answered && Number.isInteger(answeredUid) && answeredUid > 0 ? { folder: String(p.answered.folder), uid: answeredUid } : null,
    });
    await removeMailUploads(session.email, p.uploads ?? []);
    await rememberRecipients(session.email, [mail.to, mail.cc, mail.bcc]).catch(() => undefined);
    return { ok: true };
  } catch (err) {
    if (err instanceof TooLargeError) return { ok: false, error: "too_large" };
    if (err instanceof MailAuthError) return { ok: false, error: "expired" };
    const e = err as { responseCode?: number; code?: string };
    if (e.code === "EAUTH" || e.responseCode === 535) return { ok: false, error: "auth" };
    console.error("webmail send failed", e.code ?? "", e.responseCode ?? "");
    return { ok: false, error: "failed" };
  }
}
