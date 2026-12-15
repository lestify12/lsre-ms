"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { mailLogin } from "@/lib/webmail/login";
import { getForwardAttachments, MAX_ATTACHMENT_BYTES, MAX_FORWARD_BYTES, MailAuthError, moveMessage, sendMessage, setFlagged, setSeen } from "@/lib/webmail/mailbox";
import { endMailSession, mailBase, requireMailSession, startMailSession } from "@/lib/webmail/session";

function str(formData: FormData, name: string, max = 500): string {
  return String(formData.get(name) ?? "").slice(0, max);
}

function folderUrl(base: string, folder: string, extra = "") {
  const q = folder && folder !== "INBOX" ? `?f=${encodeURIComponent(folder)}${extra ? `&${extra}` : ""}` : extra ? `?${extra}` : "";
  return `${base}/${q}`;
}

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}

export async function mailLoginAction(formData: FormData) {
  const base = await mailBase();
  const email = str(formData, "email", 200);
  const result = await mailLogin(email, str(formData, "password", 500), await clientIp());
  if (!result.ok) redirect(`${base}/login?error=${result.reason}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
  const user = await getDb().selectFrom("users").select("fullName").where("email", "=", result.email).executeTakeFirst();
  await startMailSession({ email: result.email, password: str(formData, "password", 500), name: user?.fullName ?? "" }, formData.get("remember") === "1");
  redirect(`${base}/`);
}

export async function mailLogoutAction() {
  await endMailSession();
  redirect(`${await mailBase()}/login`);
}

/** Buttons on a message: delete, spam, not spam, mark unread, flag. */
export async function messageAction(formData: FormData) {
  const session = await requireMailSession();
  const base = await mailBase();
  const folder = str(formData, "f") || "INBOX";
  const uid = Number(formData.get("u"));
  const op = str(formData, "op", 20);
  if (!Number.isInteger(uid) || uid <= 0) redirect(folderUrl(base, folder));
  try {
    if (op === "trash" || op === "junk" || op === "inbox" || op === "archive") {
      await moveMessage(session, folder, uid, op);
      redirect(folderUrl(base, folder));
    }
    if (op === "unread") {
      await setSeen(session, folder, uid, false);
      redirect(folderUrl(base, folder));
    }
    if (op === "flag" || op === "unflag") {
      await setFlagged(session, folder, uid, op === "flag");
      redirect(`${base}/read?f=${encodeURIComponent(folder)}&u=${uid}`);
    }
  } catch (err) {
    if (err instanceof MailAuthError) {
      await endMailSession();
      redirect(`${base}/login?error=expired`);
    }
    throw err;
  }
  redirect(folderUrl(base, folder));
}

export type SendState = { error?: "recipients" | "too_large" | "failed" | "auth" } | null;

export async function sendAction(_prev: SendState, formData: FormData): Promise<SendState> {
  const session = await requireMailSession();
  const base = await mailBase();
  const to = str(formData, "to", 2000).trim();
  if (!to || !/@/.test(to)) return { error: "recipients" };
  const files = formData.getAll("attachments").filter((f): f is File => f instanceof File && f.size > 0);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > MAX_ATTACHMENT_BYTES) return { error: "too_large" };
  const answeredUid = Number(formData.get("answeredUid"));
  const answeredFolder = str(formData, "answeredFolder");
  const forwardUid = Number(formData.get("forwardUid"));
  const forwardFolder = str(formData, "forwardFolder");
  try {
    const uploaded = await Promise.all(
      files.map(async (f) => ({ filename: f.name, contentType: f.type || "application/octet-stream", content: Buffer.from(await f.arrayBuffer()) })),
    );
    const forwarded =
      forwardFolder && Number.isInteger(forwardUid) && forwardUid > 0 && formData.get("forwardFiles") === "1"
        ? await getForwardAttachments(session, forwardFolder, forwardUid)
        : [];
    if (forwarded.reduce((sum, f) => sum + f.content.length, 0) > MAX_FORWARD_BYTES) return { error: "too_large" };
    await sendMessage(session, {
      to,
      cc: str(formData, "cc", 2000).trim(),
      bcc: str(formData, "bcc", 2000).trim(),
      subject: str(formData, "subject", 500),
      text: String(formData.get("text") ?? "").slice(0, 200_000),
      inReplyTo: str(formData, "inReplyTo", 1000) || null,
      references: str(formData, "references", 8000).split(/\s+/).filter(Boolean),
      attachments: [...forwarded, ...uploaded],
      answered: answeredFolder && Number.isInteger(answeredUid) && answeredUid > 0 ? { folder: answeredFolder, uid: answeredUid } : null,
    });
  } catch (err) {
    if (err instanceof MailAuthError) return { error: "auth" };
    const e = err as { responseCode?: number; code?: string };
    if (e.code === "EAUTH" || e.responseCode === 535) return { error: "auth" };
    console.error("webmail send failed", e.code ?? "", e.responseCode ?? "");
    return { error: "failed" };
  }
  redirect(`${base}/?sent=1`);
}
