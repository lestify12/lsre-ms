import "server-only";
import { longDate } from "@/app/webmail/ui";
import { getInlineImages, getMessage, listFolders, type Address, type FullMessage } from "./mailbox";
import { editableHtml, plainTextHtml } from "./render";
import type { MailSession } from "./session";
import { getMailSettings } from "./settings";

export type ComposeDefaults = {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  html: string;
  inReplyTo: string;
  references: string;
  answered: { folder: string; uid: number } | null;
  draftUid: number | null;
  source: { folder: string; uid: number; files: { index: number; filename: string; size: number }[] } | null;
};

/** What a compose link asks for: mode (reply | all | forward), f + u (the email), draft (a draft's uid), to. */
export type ComposeRequest = { mode?: string; f?: string; u?: string; draft?: string; to?: string };

export type ComposeStart = {
  title: string;
  defaults: ComposeDefaults;
  /** The email this answers or forwards, or the draft folder when a draft is opened again. */
  folder: string;
  uid: number | null;
  editingDraft: boolean;
};

const fmt = (a: Address) => (a.name ? `${a.name.replace(/[",<>]/g, "")} <${a.address}>` : a.address);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function prefix(subject: string, tag: "Re" | "Fwd") {
  const re = tag === "Re" ? /^\s*re\s*:/i : /^\s*(fwd?|fw)\s*:/i;
  return re.test(subject) ? subject : `${tag}: ${subject}`;
}

function bodyOf(msg: FullMessage, inline: Record<string, string>) {
  return msg.html ? editableHtml(msg.html, inline) : plainTextHtml(msg.text);
}

const QUOTE = "margin:0 0 0 .8ex;border-left:1px solid #d4d4d8;padding-left:1ex";

function quoted(msg: FullMessage, inline: Record<string, string>) {
  const from = msg.from.map(fmt).join(", ") || "someone";
  return `<p>On ${esc(longDate(msg.date))}, ${esc(from)} wrote:</p><blockquote style="${QUOTE}">${bodyOf(msg, inline)}</blockquote>`;
}

function forwarded(msg: FullMessage, inline: Record<string, string>) {
  const rows = [
    `From: ${msg.from.map(fmt).join(", ")}`,
    `Date: ${longDate(msg.date)}`,
    `Subject: ${msg.subject}`,
    `To: ${msg.to.map(fmt).join(", ")}`,
    ...(msg.cc.length ? [`Cc: ${msg.cc.map(fmt).join(", ")}`] : []),
  ];
  return `<p>---------- Forwarded message ----------<br>${rows.map(esc).join("<br>")}</p>${bodyOf(msg, inline)}`;
}

function signatureBlock(html: string) {
  return html ? `<p><br></p><div data-signature="1">${html}</div>` : "";
}

/** The starting point of a new email, reply, forward or reopened draft. Throws MailAuthError when signed out. */
export async function startCompose(session: MailSession, req: ComposeRequest): Promise<ComposeStart> {
  const mode = req.mode ?? "";
  const draftUid = Number(req.draft);
  const editingDraft = Number.isInteger(draftUid) && draftUid > 0;
  let folderPath = req.f || "INBOX";
  const uid = editingDraft ? draftUid : Number(req.u);
  const replying = (mode === "reply" || mode === "all" || mode === "forward") && Number.isInteger(uid) && uid > 0;

  if (editingDraft) folderPath = (await listFolders(session)).find((f) => f.role === "drafts")?.path ?? folderPath;
  const [original, settings] = await Promise.all([
    editingDraft || replying ? getMessage(session, folderPath, uid, false) : null,
    getMailSettings(session.email).catch(() => ({ signatureHtml: "" })),
  ]);
  const signature = settings.signatureHtml;
  const inline = original && original.attachments.some((a) => a.inline) ? await getInlineImages(session, folderPath, uid) : {};

  const defaults: ComposeDefaults = {
    to: (req.to ?? "").slice(0, 500),
    cc: "",
    bcc: "",
    subject: "",
    html: `<p><br></p>${signatureBlock(signature)}`,
    inReplyTo: "",
    references: "",
    answered: null,
    draftUid: null,
    source: null,
  };
  let title = "New email";
  const files = (msg: FullMessage) => msg.attachments.filter((a) => !a.inline).map((a, index) => ({ index, filename: a.filename, size: a.size }));

  if (original && editingDraft) {
    title = "Draft";
    defaults.to = original.to.map(fmt).join(", ");
    defaults.cc = original.cc.map(fmt).join(", ");
    defaults.bcc = original.bcc.map(fmt).join(", ");
    defaults.subject = original.subject;
    defaults.html = bodyOf(original, inline);
    defaults.inReplyTo = original.references.at(-1) ?? "";
    defaults.references = original.references.join(" ");
    defaults.draftUid = uid;
    defaults.source = { folder: folderPath, uid, files: files(original) };
  } else if (original && mode === "forward") {
    title = "Forward";
    defaults.subject = prefix(original.subject, "Fwd");
    defaults.html = `<p><br></p>${signatureBlock(signature)}<p><br></p>${forwarded(original, inline)}`;
    defaults.source = { folder: folderPath, uid, files: files(original) };
  } else if (original) {
    const me = session.email.toLowerCase();
    title = mode === "all" ? "Reply all" : "Reply";
    const sentByMe = original.from.some((a) => a.address.toLowerCase() === me);
    // Replying to your own sent email goes to the people it was sent to.
    const primary = sentByMe ? original.to : original.replyTo.length ? original.replyTo : original.from;
    const seen = new Set<string>([me]);
    const pick = (list: Address[]) =>
      list.filter((a) => {
        const key = a.address.toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    defaults.to = pick(primary).map(fmt).join(", ");
    if (mode === "all") defaults.cc = pick([...(sentByMe ? [] : original.to), ...original.cc]).map(fmt).join(", ");
    defaults.subject = prefix(original.subject, "Re");
    defaults.html = `<p><br></p>${signatureBlock(signature)}<p><br></p>${quoted(original, inline)}`;
    defaults.inReplyTo = original.messageId ?? "";
    defaults.references = [...original.references, ...(original.messageId ? [original.messageId] : [])].join(" ");
    defaults.answered = { folder: folderPath, uid };
  }
  return { title, defaults, folder: folderPath, uid: original ? uid : null, editingDraft: Boolean(original && editingDraft) };
}
