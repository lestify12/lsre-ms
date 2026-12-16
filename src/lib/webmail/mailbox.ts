import "server-only";
import { ImapFlow, type FetchMessageObject, type ListResponse } from "imapflow";
import { convert as htmlToText } from "html-to-text";
import iconv from "iconv-lite";
import { simpleParser, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { webmailConfig } from "./config";
import { parseInvite, type CalendarEvent } from "./ics";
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

/** Unread emails in a mailbox's Inbox (one STATUS command), for the account switcher. */
export async function inboxUnseen(session: Pick<MailSession, "email" | "password">): Promise<number> {
  return withImap(session, async (client) => {
    const status = await client.status("INBOX", { unseen: true });
    return (status && status.unseen) || 0;
  });
}

// ---- Folders ----------------------------------------------------------------------------------------------

export type FolderRole = "inbox" | "sent" | "drafts" | "junk" | "trash" | "archive" | null;
/** custom: a folder the person made (can be renamed or deleted); depth: how far it is nested, for indenting. */
export type Folder = { path: string; name: string; role: FolderRole; unseen: number; total: number; custom: boolean; depth: number };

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
      custom: false,
      depth: 0,
      parentPath: b.parentPath,
    }));
  for (const f of folders) {
    f.custom = f.role === null;
    // cPanel keeps every folder under INBOX ("INBOX.Clients"); show those at the top level.
    let depth = 0;
    let parent: string | undefined = f.parentPath;
    while (parent && parent.toUpperCase() !== "INBOX") {
      depth++;
      parent = folders.find((x) => x.path === parent)?.parentPath;
    }
    f.depth = f.role ? 0 : depth;
  }
  const rank = (f: Folder) => (f.role ? ROLE_ORDER.indexOf(f.role) : ROLE_ORDER.length);
  return folders
    .map((f): Folder => ({ path: f.path, name: f.name, role: f.role, unseen: f.unseen, total: f.total, custom: f.custom, depth: f.depth }))
    .sort((a, b) => rank(a) - rank(b) || (a.role ? 0 : a.path.localeCompare(b.path)));
}

export async function listFolders(session: MailSession): Promise<Folder[]> {
  return withImap(session, folderList);
}

/** One special folder's path. A plain LIST (no message counts), so it stays quick on big mailboxes. */
async function folderFor(client: ImapFlow, role: Exclude<FolderRole, null>): Promise<string | null> {
  if (role === "inbox") return "INBOX";
  const boxes = await client.list();
  return boxes.find((b) => !b.flags?.has("\\Noselect") && !b.flags?.has("\\NonExistent") && roleOf(b) === role)?.path ?? null;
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
  /** The first words of the text, for the list. */
  preview: string;
  /** Set when the list spans several folders (searching everywhere): the folder this email is in. */
  folder?: string;
};

/** Narrows a list: unread, flagged, or with attached files. */
export type ListFilter = "unread" | "flagged" | "files";
export const LIST_FILTERS: ListFilter[] = ["unread", "flagged", "files"];

// imapflow's search query shape (kept loose: the library's own type is not exported in a stable way).
type SearchQuery = Record<string, unknown>;

function searchQuery(query: string | undefined, filter: ListFilter | undefined): SearchQuery {
  const parts: SearchQuery = {};
  const q = query?.trim();
  if (q) parts.or = [{ from: q }, { to: q }, { cc: q }, { subject: q }, { body: q }];
  if (filter === "unread") parts.seen = false;
  if (filter === "flagged") parts.flagged = true;
  // Emails with files are "multipart/mixed"; a good guide without opening every email.
  if (filter === "files") parts.header = { "content-type": "multipart/mixed" };
  if (!Object.keys(parts).length) parts.all = true;
  return parts;
}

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
    preview: "",
  };
}

type Structure = NonNullable<FetchMessageObject["bodyStructure"]>;

/** The part holding the text to preview: the first plain-text part, else the first HTML part. */
function previewPart(node: Structure | undefined): Structure | null {
  if (!node) return null;
  const found: Structure[] = [];
  const walk = (n: Structure) => {
    if (n.disposition?.toLowerCase() === "attachment") return;
    if (n.childNodes?.length) n.childNodes.forEach(walk);
    else if (n.type === "text/plain" || n.type === "text/html") found.push(n);
  };
  walk(node);
  return found.find((n) => n.type === "text/plain") ?? found[0] ?? null;
}

function decodePart(raw: Buffer, encoding: string | undefined, charset: string | undefined): string {
  let bytes = raw;
  const enc = (encoding ?? "").toLowerCase();
  if (enc === "base64") {
    const text = raw.toString("ascii").replace(/[^A-Za-z0-9+/=]/g, "");
    bytes = Buffer.from(text.slice(0, text.length - (text.length % 4)), "base64");
  } else if (enc === "quoted-printable") {
    const text = raw
      .toString("binary")
      .replace(/=\r?\n/g, "")
      .replace(/=[0-9A-F]{0,1}$/i, "");
    bytes = Buffer.from(text.replace(/=([0-9A-F]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))), "binary");
  }
  const cs = (charset ?? "utf-8").toLowerCase();
  return iconv.encodingExists(cs) ? iconv.decode(bytes, cs) : bytes.toString("utf8");
}

function previewText(text: string, html: boolean): string {
  const plain = html ? htmlToText(text, { wordwrap: false, selectors: [{ selector: "a", options: { ignoreHref: true } }, { selector: "img", format: "skip" }] }) : text;
  return plain
    .split(/\r?\n/)
    .filter((line) => !line.startsWith(">"))
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/\uFFFD/g, "")
    .trim()
    .slice(0, 180);
}

/** Adds the first words of each email, fetching only the start of its text part. */
async function addPreviews(client: ImapFlow, messages: MessageSummary[], structures: Map<number, Structure | undefined>) {
  const byKey = new Map<string, { uid: number; part: Structure }[]>();
  for (const m of messages) {
    const part = previewPart(structures.get(m.uid));
    if (!part) continue;
    const key = part.part ?? "1";
    byKey.set(key, [...(byKey.get(key) ?? []), { uid: m.uid, part }]);
  }
  const index = new Map(messages.map((m) => [m.uid, m]));
  for (const [key, items] of byKey) {
    const parts = new Map(items.map((i) => [i.uid, i.part]));
    try {
      for await (const msg of client.fetch(
        items.map((i) => i.uid),
        { uid: true, bodyParts: [{ key, start: 0, maxLength: 3000 }] },
        { uid: true },
      )) {
        const raw = msg.bodyParts?.get(key) ?? msg.bodyParts?.get(key.toLowerCase());
        const part = parts.get(msg.uid);
        const target = index.get(msg.uid);
        if (!raw || !part || !target) continue;
        target.preview = previewText(decodePart(raw, part.encoding, part.parameters?.charset), part.type === "text/html");
      }
    } catch {
      // A preview is a nice-to-have: show the list without it.
    }
  }
}

export async function listMessages(
  session: MailSession,
  folderPath: string,
  options: { page: number; query?: string; filter?: ListFilter },
): Promise<{ folders: Folder[]; folder: Folder | null; messages: MessageSummary[]; total: number; page: number; pages: number }> {
  return withImap(session, async (client) => {
    const folders = await folderList(client);
    const folder = folders.find((f) => f.path === folderPath) ?? null;
    if (!folder) return { folders, folder, messages: [], total: 0, page: 1, pages: 1 };
    const lock = await client.getMailboxLock(folder.path, { readOnly: true });
    try {
      const found = await client.search(searchQuery(options.query, options.filter), { uid: true });
      const uids = (Array.isArray(found) ? found : []).sort((a, b) => b - a);
      const total = uids.length;
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const page = Math.min(Math.max(1, options.page), pages);
      const slice = uids.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      const messages: MessageSummary[] = [];
      const structures = new Map<number, Structure | undefined>();
      if (slice.length) {
        for await (const msg of client.fetch(slice, { uid: true, envelope: true, flags: true, internalDate: true, size: true, bodyStructure: true }, { uid: true })) {
          messages.push(summary(msg));
          structures.set(msg.uid, msg.bodyStructure);
        }
        await addPreviews(client, messages, structures);
      }
      messages.sort((a, b) => b.uid - a.uid);
      return { folders, folder, messages, total, page, pages };
    } finally {
      lock.release();
    }
  });
}

/** How many matches searching everywhere shows (the newest). */
export const SEARCH_ALL_LIMIT = 60;

/**
 * Searches every folder except Trash and Junk, and returns the newest matches with the folder each is in.
 * Paging doesn't apply: it shows the newest SEARCH_ALL_LIMIT.
 */
export async function searchAllFolders(
  session: MailSession,
  options: { query?: string; filter?: ListFilter },
): Promise<{ folders: Folder[]; messages: MessageSummary[]; total: number }> {
  return withImap(session, async (client) => {
    const folders = await folderList(client);
    const messages: MessageSummary[] = [];
    let total = 0;
    for (const f of folders) {
      if (f.role === "trash" || f.role === "junk" || f.total === 0) continue;
      const lock = await client.getMailboxLock(f.path, { readOnly: true });
      try {
        const found = await client.search(searchQuery(options.query, options.filter), { uid: true });
        const uids = (Array.isArray(found) ? found : []).sort((a, b) => b - a);
        total += uids.length;
        const slice = uids.slice(0, SEARCH_ALL_LIMIT);
        if (!slice.length) continue;
        const batch: MessageSummary[] = [];
        const structures = new Map<number, Structure | undefined>();
        for await (const msg of client.fetch(slice, { uid: true, envelope: true, flags: true, internalDate: true, size: true, bodyStructure: true }, { uid: true })) {
          batch.push({ ...summary(msg), folder: f.path });
          structures.set(msg.uid, msg.bodyStructure);
        }
        await addPreviews(client, batch, structures).catch(() => undefined);
        messages.push(...batch);
      } catch {
        // A folder that can't be searched adds nothing.
      } finally {
        lock.release();
      }
    }
    messages.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    return { folders, messages: messages.slice(0, SEARCH_ALL_LIMIT), total };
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
  draft: boolean;
  bcc: Address[];
  /** A meeting invite sent with the email, and which attachment holds it. */
  calendar: (CalendarEvent & { attachment: number }) | null;
};

function parsedAddresses(value: ParsedMail["to"]): Address[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((group) => group.value.map((a) => ({ name: a.name ?? "", address: a.address ?? "" })));
}

function inviteOf(parsed: ParsedMail): FullMessage["calendar"] {
  const index = parsed.attachments.findIndex((a) => /^text\/calendar$|^application\/ics$/i.test(a.contentType ?? "") || /\.ics$/i.test(a.filename ?? ""));
  if (index < 0) return null;
  const event = parseInvite(parsed.attachments[index].content.toString("utf8"));
  return event ? { ...event, attachment: index } : null;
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
        draft: msg.flags?.has("\\Draft") ?? false,
        bcc: parsedAddresses(parsed.bcc),
        calendar: inviteOf(parsed),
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

/** The files of a message (for forwarding, or a draft's), in order. Pictures shown inside the text are left out. */
export async function getMessageFiles(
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

/** Pictures shown inside an email's text, by cid, as data: addresses (up to `limit` bytes together). */
export async function getInlineImages(session: MailSession, folderPath: string, uid: number, limit = 3 * 1024 * 1024): Promise<Record<string, string>> {
  return withImap(session, async (client) => {
    const lock = await client.getMailboxLock(folderPath, { readOnly: true });
    try {
      const msg = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!msg || !msg.source) return {};
      const parsed = await parseSource(msg.source);
      const out: Record<string, string> = {};
      let total = 0;
      for (const a of parsed.attachments) {
        if (!a.cid || !/^image\/(png|gif|jpe?g|webp)$/i.test(a.contentType ?? "")) continue;
        total += a.content.length;
        if (total > limit) break;
        out[a.cid] = `data:${a.contentType.toLowerCase()};base64,${a.content.toString("base64")}`;
      }
      return out;
    } finally {
      lock.release();
    }
  });
}

// ---- Changes -----------------------------------------------------------------------------------------------

export type MoveTarget = "trash" | "junk" | "inbox" | "archive" | { path: string };
export type Change = { seen?: boolean; flagged?: boolean; move?: MoveTarget };

const uidSet = (uids: number[]) => uids.filter((u) => Number.isInteger(u) && u > 0).join(",");

/**
 * Changes one or more emails in a folder: read/unread, flag, or move. Moving to the Trash from the Trash (or
 * when there is no Trash) deletes for good.
 */
export async function changeMessages(session: MailSession, folderPath: string, uids: number[], change: Change) {
  const set = uidSet(uids);
  if (!set) return;
  await withImap(session, async (client) => {
    let target: string | null = null;
    if (change.move) {
      if (typeof change.move === "object") {
        const folders = await folderList(client);
        if (!folders.some((f) => f.path === (change.move as { path: string }).path)) throw new Error("no such folder");
        target = change.move.path;
      } else {
        target = await folderFor(client, change.move);
      }
    }
    const lock = await client.getMailboxLock(folderPath);
    try {
      if (change.seen === true) await client.messageFlagsAdd(set, ["\\Seen"], { uid: true });
      if (change.seen === false) await client.messageFlagsRemove(set, ["\\Seen"], { uid: true });
      if (change.flagged === true) await client.messageFlagsAdd(set, ["\\Flagged"], { uid: true });
      if (change.flagged === false) await client.messageFlagsRemove(set, ["\\Flagged"], { uid: true });
      if (change.move) {
        if (change.move === "trash" && (!target || target === folderPath)) await client.messageDelete(set, { uid: true });
        else if (target && target !== folderPath) await client.messageMove(set, target, { uid: true });
      }
    } finally {
      lock.release();
    }
  });
}

/** Deletes every email in the Trash or Junk folder for good. */
export async function emptyFolder(session: MailSession, folderPath: string) {
  await withImap(session, async (client) => {
    const folder = (await folderList(client)).find((f) => f.path === folderPath);
    if (!folder || (folder.role !== "trash" && folder.role !== "junk")) throw new Error("only Trash and Junk can be emptied");
    const lock = await client.getMailboxLock(folderPath);
    try {
      if ((client.mailbox && client.mailbox.exists) || 0) await client.messageDelete("1:*");
    } finally {
      lock.release();
    }
  });
}

// ---- Folders the person makes ------------------------------------------------------------------------------

export class FolderNameError extends Error {}

function cleanFolderName(name: string, delimiter: string): string {
  const clean = name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60);
  if (!clean || clean.includes(delimiter) || /^inbox$/i.test(clean) || /[*%]/.test(clean)) throw new FolderNameError("bad name");
  return clean;
}

/** Where new folders go: under INBOX on cPanel servers ("INBOX.Clients"), at the top elsewhere. */
async function newFolderPrefix(client: ImapFlow): Promise<{ prefix: string; delimiter: string }> {
  const ns = client.namespaces?.personal?.[0];
  const delimiter = ns?.delimiter || (await client.list()).find((b) => b.delimiter)?.delimiter || ".";
  return { prefix: ns?.prefix ?? "", delimiter };
}

export async function createFolder(session: MailSession, name: string): Promise<string> {
  return withImap(session, async (client) => {
    const { prefix, delimiter } = await newFolderPrefix(client);
    const path = `${prefix}${cleanFolderName(name, delimiter)}`;
    if ((await folderList(client)).some((f) => f.path.toLowerCase() === path.toLowerCase())) throw new FolderNameError("exists");
    await client.mailboxCreate(path);
    await client.mailboxSubscribe(path).catch(() => undefined);
    return path;
  });
}

export async function renameFolder(session: MailSession, path: string, name: string): Promise<string> {
  return withImap(session, async (client) => {
    const folder = (await folderList(client)).find((f) => f.path === path);
    if (!folder?.custom) throw new FolderNameError("not yours");
    const { delimiter } = await newFolderPrefix(client);
    const cut = path.lastIndexOf(delimiter);
    const next = `${cut >= 0 ? path.slice(0, cut + 1) : ""}${cleanFolderName(name, delimiter)}`;
    if (next !== path) await client.mailboxRename(path, next);
    return next;
  });
}

/** Deletes a folder the person made; its emails go to the Trash first. */
export async function deleteFolder(session: MailSession, path: string) {
  await withImap(session, async (client) => {
    const folders = await folderList(client);
    const folder = folders.find((f) => f.path === path);
    if (!folder?.custom) throw new FolderNameError("not yours");
    const trash = folders.find((f) => f.role === "trash")?.path;
    if (trash && folder.total > 0) {
      const lock = await client.getMailboxLock(path);
      try {
        await client.messageMove("1:*", trash);
      } finally {
        lock.release();
      }
    }
    await client.mailboxDelete(path);
  });
}

// ---- New mail -------------------------------------------------------------------------------------------------

/** Folder counts, and Inbox emails newer than `sinceUid` (for alerts). */
export async function checkNewMail(session: MailSession, sinceUid: number): Promise<{ folders: Folder[]; latestUid: number; fresh: MessageSummary[] }> {
  return withImap(session, async (client) => {
    const folders = await folderList(client);
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      const all = await client.search({ all: true }, { uid: true });
      const uids = Array.isArray(all) ? all : [];
      const latestUid = uids.length ? Math.max(...uids) : 0;
      const fresh: MessageSummary[] = [];
      const newer = sinceUid > 0 ? uids.filter((u) => u > sinceUid).sort((a, b) => b - a).slice(0, 5) : [];
      if (newer.length) {
        const structures = new Map<number, Structure | undefined>();
        for await (const msg of client.fetch(newer, { uid: true, envelope: true, flags: true, internalDate: true, size: true, bodyStructure: true }, { uid: true })) {
          const m = summary(msg);
          structures.set(m.uid, msg.bodyStructure);
          if (!m.seen) fresh.push(m);
        }
        await addPreviews(client, fresh, structures).catch(() => undefined);
      }
      return { folders, latestUid, fresh };
    } finally {
      lock.release();
    }
  });
}

// ---- Conversation ------------------------------------------------------------------------------------------

export type ConversationItem = MessageSummary & { folder: string };

/** The other emails in the same conversation, from the Inbox, Sent and the open folder, oldest first. */
export async function getConversation(session: MailSession, msg: Pick<FullMessage, "folder" | "uid" | "messageId" | "references">): Promise<ConversationItem[]> {
  const ids = [...new Set([...msg.references, msg.messageId].filter((x): x is string => Boolean(x)))].slice(-20);
  if (!ids.length) return [];
  return withImap(session, async (client) => {
    const folders = await folderList(client);
    const paths = [...new Set(["INBOX", msg.folder, folders.find((f) => f.role === "sent")?.path].filter((x): x is string => Boolean(x)))];
    const items: ConversationItem[] = [];
    for (const path of paths) {
      const lock = await client.getMailboxLock(path, { readOnly: true });
      try {
        const terms = ids.flatMap((id): { header: Record<string, string> }[] => [
          { header: { "message-id": id } },
          { header: { references: id } },
          { header: { "in-reply-to": id } },
        ]);
        const found = await client.search({ or: terms }, { uid: true });
        const uids = (Array.isArray(found) ? found : []).filter((u) => !(path === msg.folder && u === msg.uid)).slice(-30);
        if (!uids.length) continue;
        for await (const m of client.fetch(uids, { uid: true, envelope: true, flags: true, internalDate: true, size: true, bodyStructure: true }, { uid: true })) {
          items.push({ ...summary(m), folder: path });
        }
      } catch {
        // A folder that can't be searched just adds nothing.
      } finally {
        lock.release();
      }
    }
    return items.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  });
}

// ---- Sending and drafts -------------------------------------------------------------------------------------

export type OutgoingFile = { filename: string; contentType: string; content: Buffer };
export type Outgoing = {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  /** The body as written (already made safe); the plain-text version is made from it. */
  html: string;
  inReplyTo?: string | null;
  references?: string[];
  attachments?: OutgoingFile[];
  /** Answered: the message this replies to, flagged \Answered after sending. */
  answered?: { folder: string; uid: number } | null;
  /** The draft this was written in, deleted once sent. */
  draftUid?: number | null;
};

const BODY_STYLE = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#18181b";

export function plainVersion(html: string): string {
  return htmlToText(html, { wordwrap: 78, selectors: [{ selector: "img", format: "skip" }] });
}

function composeMessage(session: MailSession, mail: Omit<Outgoing, "answered" | "draftUid">) {
  return {
    from: session.name ? { name: session.name, address: session.email } : session.email,
    to: mail.to || undefined,
    cc: mail.cc || undefined,
    bcc: mail.bcc || undefined,
    subject: mail.subject,
    text: plainVersion(mail.html),
    html: `<div style="${BODY_STYLE}">${mail.html}</div>`,
    inReplyTo: mail.inReplyTo || undefined,
    references: mail.references?.length ? mail.references : undefined,
    attachments: mail.attachments,
    // Pictures pasted into the text travel inside the email.
    attachDataUrls: true,
  };
}

async function compile(message: ReturnType<typeof composeMessage>, extra: Record<string, unknown> = {}): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) =>
    new MailComposer({ ...message, ...extra, date: new Date() }).compile().build((err, out) => (err ? reject(err) : resolve(out))),
  );
}

async function removeDraft(client: ImapFlow, uid: number | null | undefined, known?: string | null) {
  if (!uid) return;
  const drafts = known ?? (await folderFor(client, "drafts"));
  if (!drafts) return;
  const lock = await client.getMailboxLock(drafts);
  try {
    await client.messageDelete(String(uid), { uid: true });
  } finally {
    lock.release();
  }
}

/** Sends as the signed-in person through the mail server, then keeps a copy in their Sent folder. */
export async function sendMessage(session: MailSession, mail: Outgoing): Promise<void> {
  const cfg = webmailConfig();
  const message = composeMessage(session, mail);
  const transport = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpPort !== 587 && cfg.smtpPort !== 25, // 587 and 25 upgrade with STARTTLS; 465 is TLS from the start
    auth: { user: session.email, pass: session.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 120_000,
  });
  await transport.sendMail(message);

  // A copy for the Sent folder (with Bcc, which only the sender sees).
  const raw = await compile(message, { keepBcc: true });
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
    await removeDraft(client, mail.draftUid);
  }).catch(() => undefined);
}

/**
 * Saves the email being written into Drafts, replacing the previous copy. Returns the new copy's number, so the
 * next save (or sending) can replace it.
 */
export async function saveDraft(session: MailSession, mail: Omit<Outgoing, "answered">): Promise<{ uid: number | null; folder: string | null }> {
  const message = composeMessage(session, mail);
  const raw = await compile(message, { keepBcc: true });
  // One connection: find Drafts, add the new copy, remove the old one.
  return withImap(session, async (client) => {
    const drafts = await folderFor(client, "drafts");
    if (!drafts) return { uid: null, folder: null };
    const res = await client.append(drafts, raw, ["\\Draft", "\\Seen"]);
    const uid = res && res.uid ? res.uid : null;
    if (mail.draftUid && mail.draftUid !== uid) await removeDraft(client, mail.draftUid, drafts);
    return { uid, folder: drafts };
  });
}

export async function discardDraft(session: MailSession, uid: number) {
  await withImap(session, (client) => removeDraft(client, uid));
}
