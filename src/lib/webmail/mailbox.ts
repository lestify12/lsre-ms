import "server-only";
import { ImapFlow, type FetchMessageObject, type ListResponse } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { webmailConfig } from "./config";
import type { MailSession } from "./session";

/**
 * Everything the webmail does with a mailbox. Each call opens its own IMAP connection with the person's address
 * and password (serverless hosting keeps no connection between requests) and closes it when done.
 */

export const PAGE_SIZE = 40;
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
/** Files forwarded from an email already on the server don't pass through the upload, so they may be larger. */
export const MAX_FORWARD_BYTES = 20 * 1024 * 1024;

export class MailAuthError extends Error {}
export class MailUnavailableError extends Error {}

function imapClient(email: string, password: string) {
  const cfg = webmailConfig();
  return new ImapFlow({
    host: cfg.imapHost,
    port: cfg.imapPort,
    secure: cfg.imapPort !== 143, // 143 is the plain port (STARTTLS); every other IMAP port is TLS from the start
    auth: { user: email, pass: password },
    logger: false,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
    disableAutoIdle: true,
  });
}

async function withImap<T>(session: Pick<MailSession, "email" | "password">, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = imapClient(session.email, session.password);
  client.on("error", () => {});
  try {
    await client.connect();
  } catch (err) {
    const e = err as { authenticationFailed?: boolean; responseText?: string; message?: string };
    if (e.authenticationFailed || /auth|credentials|login/i.test(`${e.responseText ?? ""} ${e.message ?? ""}`)) {
      throw new MailAuthError("authentication failed");
    }
    throw new MailUnavailableError(e.message ?? "connection failed");
  }
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/** Checks an address and password against the mail server. Throws MailAuthError or MailUnavailableError. */
export async function verifyMailLogin(email: string, password: string): Promise<void> {
  await withImap({ email, password }, async () => undefined);
}

// ---- Folders ----------------------------------------------------------------------------------------------

export type FolderRole = "inbox" | "sent" | "drafts" | "junk" | "trash" | "archive" | null;
export type Folder = { path: string; name: string; role: FolderRole; unseen: number; total: number };

const ROLE_ORDER: FolderRole[] = ["inbox", "drafts", "sent", "archive", "junk", "trash"];

function roleOf(box: ListResponse): FolderRole {
  if (box.path.toUpperCase() === "INBOX") return "inbox";
  const use = (box.specialUse ?? "").toLowerCase();
  if (use === "\\sent") return "sent";
  if (use === "\\drafts") return "drafts";
  if (use === "\\junk") return "junk";
  if (use === "\\trash") return "trash";
  if (use === "\\archive") return "archive";
  // Servers that don't mark special folders: go by the usual names.
  const name = box.name.toLowerCase();
  if (/^sent( items| messages)?$/.test(name)) return "sent";
  if (/^drafts?$/.test(name)) return "drafts";
  if (/^(junk|spam)( e-?mail)?$/.test(name)) return "junk";
  if (/^(trash|deleted( items| messages)?|bin)$/.test(name)) return "trash";
  if (/^archives?$/.test(name)) return "archive";
  return null;
}

async function folderList(client: ImapFlow): Promise<Folder[]> {
  const boxes = await client.list({ statusQuery: { messages: true, unseen: true } });
  const folders = boxes
    .filter((b) => !b.flags?.has("\\Noselect") && !b.flags?.has("\\NonExistent"))
    .map((b) => ({
      path: b.path,
      name: b.path.toUpperCase() === "INBOX" ? "Inbox" : b.name,
      role: roleOf(b),
      unseen: b.status?.unseen ?? 0,
      total: b.status?.messages ?? 0,
    }));
  const rank = (f: Folder) => (f.role ? ROLE_ORDER.indexOf(f.role) : ROLE_ORDER.length);
  return folders.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export async function listFolders(session: MailSession): Promise<Folder[]> {
  return withImap(session, folderList);
}

async function folderFor(client: ImapFlow, role: Exclude<FolderRole, null>): Promise<string | null> {
  if (role === "inbox") return "INBOX";
  return (await folderList(client)).find((f) => f.role === role)?.path ?? null;
}

// ---- Message lists -----------------------------------------------------------------------------------------

export type Address = { name: string; address: string };
export type MessageSummary = {
  uid: number;
  subject: string;
  from: Address | null;
  to: Address[];
  date: string | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  hasAttachments: boolean;
  size: number;
};

function addr(list: { name?: string; address?: string }[] | undefined): Address[] {
  return (list ?? []).map((a) => ({ name: a.name ?? "", address: a.address ?? "" }));
}

function hasAttachmentParts(node: FetchMessageObject["bodyStructure"] | undefined): boolean {
  if (!node) return false;
  if (node.disposition?.toLowerCase() === "attachment") return true;
  return (node.childNodes ?? []).some((child) => hasAttachmentParts(child));
}

function dateOf(value: Date | string | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function summary(msg: FetchMessageObject): MessageSummary {
  const flags = msg.flags ?? new Set<string>();
  return {
    uid: msg.uid,
    subject: msg.envelope?.subject ?? "",
    from: addr(msg.envelope?.from)[0] ?? null,
    to: addr(msg.envelope?.to),
    date: dateOf(msg.envelope?.date ?? msg.internalDate),
    seen: flags.has("\\Seen"),
    flagged: flags.has("\\Flagged"),
    answered: flags.has("\\Answered"),
    hasAttachments: hasAttachmentParts(msg.bodyStructure),
    size: msg.size ?? 0,
  };
}

export async function listMessages(
  session: MailSession,
  folderPath: string,
  options: { page: number; query?: string },
): Promise<{ folders: Folder[]; folder: Folder | null; messages: MessageSummary[]; total: number; page: number; pages: number }> {
  return withImap(session, async (client) => {
    const folders = await folderList(client);
    const folder = folders.find((f) => f.path === folderPath) ?? null;
    if (!folder) return { folders, folder, messages: [], total: 0, page: 1, pages: 1 };
    const lock = await client.getMailboxLock(folder.path, { readOnly: true });
    try {
      const q = options.query?.trim();
      let uids: number[];
      if (q) {
        const found = await client.search({ or: [{ from: q }, { to: q }, { subject: q }, { body: q }] }, { uid: true });
        uids = (Array.isArray(found) ? found : []).sort((a, b) => b - a);
      } else {
        const all = await client.search({ all: true }, { uid: true });
        uids = (Array.isArray(all) ? all : []).sort((a, b) => b - a);
      }
      const total = uids.length;
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const page = Math.min(Math.max(1, options.page), pages);
      const slice = uids.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      const messages: MessageSummary[] = [];
      if (slice.length) {
        for await (const msg of client.fetch(slice, { uid: true, envelope: true, flags: true, internalDate: true, size: true, bodyStructure: true }, { uid: true })) {
          messages.push(summary(msg));
        }
      }
      messages.sort((a, b) => b.uid - a.uid);
      return { folders, folder, messages, total, page, pages };
    } finally {
      lock.release();
    }
  });
}

// ---- One message -------------------------------------------------------------------------------------------

export type Attachment = { index: number; filename: string; contentType: string; size: number; cid: string | null; inline: boolean };
export type FullMessage = {
  uid: number;
  folder: string;
  subject: string;
  from: Address[];
  to: Address[];
  cc: Address[];
  replyTo: Address[];
  date: string | null;
  messageId: string | null;
  references: string[];
  html: string | null;
  text: string;
  attachments: Attachment[];
  seen: boolean;
  flagged: boolean;
};

function parsedAddresses(value: ParsedMail["to"]): Address[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((group) => group.value.map((a) => ({ name: a.name ?? "", address: a.address ?? "" })));
}

async function parseSource(source: Buffer): Promise<ParsedMail> {
  return simpleParser(source, { skipImageLinks: true, skipTextToHtml: false, skipTextLinks: true });
}

export async function getMessage(session: MailSession, folderPath: string, uid: number, markSeen = true): Promise<FullMessage | null> {
  return withImap(session, async (client) => {
    const lock = await client.getMailboxLock(folderPath);
    try {
      const msg = await client.fetchOne(String(uid), { uid: true, source: true, flags: true }, { uid: true });
      if (!msg || !msg.source) return null;
      const parsed = await parseSource(msg.source);
      const wasSeen = msg.flags?.has("\\Seen") ?? false;
      if (markSeen && !wasSeen) await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      const refs = parsed.references ? (Array.isArray(parsed.references) ? parsed.references : [parsed.references]) : [];
      return {
        uid,
        folder: folderPath,
        subject: parsed.subject ?? "",
        from: parsedAddresses(parsed.from as ParsedMail["to"]),
        to: parsedAddresses(parsed.to),
        cc: parsedAddresses(parsed.cc),
        replyTo: parsedAddresses(parsed.replyTo as ParsedMail["to"]),
        date: parsed.date ? parsed.date.toISOString() : null,
        messageId: parsed.messageId ?? null,
        references: refs,
        html: typeof parsed.html === "string" ? parsed.html : null,
        text: parsed.text ?? "",
        attachments: parsed.attachments.map((a, index) => ({
          index,
          filename: a.filename || `attachment-${index + 1}`,
          contentType: a.contentType || "application/octet-stream",
          size: a.size ?? a.content.length,
          cid: a.cid ?? null,
          inline: a.contentDisposition === "inline" && Boolean(a.cid),
        })),
        seen: markSeen || wasSeen,
        flagged: msg.flags?.has("\\Flagged") ?? false,
      };
    } finally {
      lock.release();
    }
  });
}

export async function getAttachment(
  session: MailSession,
  folderPath: string,
  uid: number,
  match: { index?: number; cid?: string },
): Promise<{ filename: string; contentType: string; content: Buffer } | null> {
  return withImap(session, async (client) => {
    const lock = await client.getMailboxLock(folderPath, { readOnly: true });
    try {
      const msg = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!msg || !msg.source) return null;
      const parsed = await parseSource(msg.source);
      const found =
        match.cid !== undefined
          ? parsed.attachments.find((a) => a.cid === match.cid)
          : match.index !== undefined
            ? parsed.attachments[match.index]
            : undefined;
      if (!found) return null;
      return { filename: found.filename || "attachment", contentType: found.contentType || "application/octet-stream", content: found.content };
    } finally {
      lock.release();
    }
  });
}

/** The files of a message, for forwarding them with it. Pictures shown inside the text are left out. */
export async function getForwardAttachments(
  session: MailSession,
  folderPath: string,
  uid: number,
): Promise<{ filename: string; contentType: string; content: Buffer }[]> {
  return withImap(session, async (client) => {
    const lock = await client.getMailboxLock(folderPath, { readOnly: true });
    try {
      const msg = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!msg || !msg.source) return [];
      const parsed = await parseSource(msg.source);
      return parsed.attachments
        .filter((a) => !(a.contentDisposition === "inline" && a.cid))
        .map((a, i) => ({ filename: a.filename || `attachment-${i + 1}`, contentType: a.contentType || "application/octet-stream", content: a.content }));
    } finally {
      lock.release();
    }
  });
}

// ---- Changes -----------------------------------------------------------------------------------------------

export async function setSeen(session: MailSession, folderPath: string, uid: number, seen: boolean) {
  await withImap(session, async (client) => {
    const lock = await client.getMailboxLock(folderPath);
    try {
      if (seen) await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      else await client.messageFlagsRemove(String(uid), ["\\Seen"], { uid: true });
    } finally {
      lock.release();
    }
  });
}

export async function setFlagged(session: MailSession, folderPath: string, uid: number, flagged: boolean) {
  await withImap(session, async (client) => {
    const lock = await client.getMailboxLock(folderPath);
    try {
      if (flagged) await client.messageFlagsAdd(String(uid), ["\\Flagged"], { uid: true });
      else await client.messageFlagsRemove(String(uid), ["\\Flagged"], { uid: true });
    } finally {
      lock.release();
    }
  });
}

/**
 * Moves a message to the Trash, Spam or Inbox folder. Deleting from the Trash (or when there is no Trash)
 * removes it for good.
 */
export async function moveMessage(session: MailSession, folderPath: string, uid: number, to: "trash" | "junk" | "inbox" | "archive") {
  await withImap(session, async (client) => {
    const target = await folderFor(client, to);
    const lock = await client.getMailboxLock(folderPath);
    try {
      if (to === "trash" && (!target || target === folderPath)) {
        await client.messageDelete(String(uid), { uid: true });
      } else if (target && target !== folderPath) {
        await client.messageMove(String(uid), target, { uid: true });
      }
    } finally {
      lock.release();
    }
  });
}

// ---- Sending ----------------------------------------------------------------------------------------------

export type Outgoing = {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
  attachments?: { filename: string; contentType: string; content: Buffer }[];
  /** Answered: the message this replies to, flagged \Answered after sending. */
  answered?: { folder: string; uid: number } | null;
};

function textToHtml(text: string): string {
  const esc = text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const body = esc
    .split("\n")
    .map((line) => (line.startsWith("&gt;") ? `<span style="color:#71717a">${line}</span>` : line))
    .join("<br>");
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#18181b">${body}</div>`;
}

/** Sends as the signed-in person through the mail server, then keeps a copy in their Sent folder. */
export async function sendMessage(session: MailSession, mail: Outgoing): Promise<void> {
  const cfg = webmailConfig();
  const message = {
    from: session.name ? { name: session.name, address: session.email } : session.email,
    to: mail.to,
    cc: mail.cc || undefined,
    bcc: mail.bcc || undefined,
    subject: mail.subject,
    text: mail.text,
    html: textToHtml(mail.text),
    inReplyTo: mail.inReplyTo || undefined,
    references: mail.references?.length ? mail.references : undefined,
    attachments: mail.attachments,
  };
  const transport = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpPort !== 587 && cfg.smtpPort !== 25, // 587 and 25 upgrade with STARTTLS; 465 is TLS from the start
    auth: { user: session.email, pass: session.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
  });
  await transport.sendMail(message);

  // A copy for the Sent folder, without Bcc shown to anyone but the sender.
  const raw = await new Promise<Buffer>((resolve, reject) =>
    new MailComposer({ ...message, date: new Date() }).compile().build((err, out) => (err ? reject(err) : resolve(out))),
  );
  await withImap(session, async (client) => {
    const sent = await folderFor(client, "sent");
    if (sent) await client.append(sent, raw, ["\\Seen"]);
    if (mail.answered) {
      const lock = await client.getMailboxLock(mail.answered.folder);
      try {
        await client.messageFlagsAdd(String(mail.answered.uid), ["\\Answered"], { uid: true });
      } finally {
        lock.release();
      }
    }
  }).catch(() => undefined);
}
