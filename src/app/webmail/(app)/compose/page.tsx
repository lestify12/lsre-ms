import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getInlineImages, getMessage, listFolders, MailAuthError, type Address, type FullMessage } from "@/lib/webmail/mailbox";
import { editableHtml, plainTextHtml } from "@/lib/webmail/render";
import { mailBase, requireMailSession } from "@/lib/webmail/session";
import { getMailSettings } from "@/lib/webmail/settings";
import { Icon, ICON, listHref, longDate, messageHref } from "../../ui";
import { ComposeForm, type ComposeDefaults } from "./compose-form";

export const metadata = { title: "New email" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function ComposePage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<div className="m-6 h-96 flex-1 animate-pulse rounded-xl bg-zinc-100" />}>
      <Compose searchParams={searchParams} />
    </Suspense>
  );
}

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

async function Compose({ searchParams }: { searchParams: Params }) {
  const session = await requireMailSession();
  const base = await mailBase();
  const params = await searchParams;
  const mode = one(params.mode);
  const draftUid = Number(one(params.draft));
  const editingDraft = Number.isInteger(draftUid) && draftUid > 0;
  let folderPath = one(params.f) || "INBOX";
  const uid = editingDraft ? draftUid : Number(one(params.u));
  const replying = (mode === "reply" || mode === "all" || mode === "forward") && Number.isInteger(uid) && uid > 0;

  let original: FullMessage | null = null;
  let inline: Record<string, string> = {};
  let signature = "";
  try {
    if (editingDraft) folderPath = (await listFolders(session)).find((f) => f.role === "drafts")?.path ?? folderPath;
    const [msg, settings] = await Promise.all([
      editingDraft || replying ? getMessage(session, folderPath, uid, false) : null,
      getMailSettings(session.email).catch(() => ({ signatureHtml: "" })),
    ]);
    original = msg;
    signature = settings.signatureHtml;
    if (original && original.attachments.some((a) => a.inline)) inline = await getInlineImages(session, folderPath, uid);
  } catch (err) {
    if (err instanceof MailAuthError) redirect(`${base}/login?error=expired`);
    throw err;
  }

  const defaults: ComposeDefaults = {
    to: one(params.to).slice(0, 500),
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
  const files = (msg: FullMessage) =>
    msg.attachments.filter((a) => !a.inline).map((a, index) => ({ index, filename: a.filename, size: a.size }));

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
  const cancelHref = original && !editingDraft ? messageHref(base, folderPath, uid) : listHref(base, editingDraft ? folderPath : "INBOX");

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-zinc-50/60 md:p-6">
      {/* A fixed frame: title at the top, Send bar at the bottom, only the email in between scrolls. */}
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col bg-white md:rounded-lg md:border md:border-zinc-200 md:shadow-sm">
          <div
            className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200 px-2 md:px-4"
            style={{ paddingTop: "env(safe-area-inset-top)" }}
          >
            <a href={cancelHref} aria-label="Back" className="grid size-9 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 md:hidden">
              <Icon d={ICON.back} className="size-5" />
            </a>
            <h1 className="text-sm font-semibold">{title}</h1>
          </div>
          <ComposeForm defaults={defaults} cancelHref={cancelHref} doneHref={`${listHref(base, "INBOX")}?sent=1`} />
      </div>
    </div>
  );
}
