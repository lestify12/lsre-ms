import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { deleteObject, directUploadTarget, getObject, objectSize, putObject } from "../storage";

/**
 * Attachments for the mail app. The browser sends each file to storage first (straight to the bucket where
 * there is one, so files can be larger than a request to the app may be) and gets a signed token for it; the
 * email is then sent with the tokens. Files are removed once sent; any left over go with the daily clean-up
 * of incoming/ (after a day).
 */

/** Per email, all files together; the mail server's own limit is higher, base64 makes files a third bigger. */
export const MAIL_ATTACHMENT_LIMIT = 20 * 1024 * 1024;
const TTL_SECONDS = 6 * 3600;

type Body = { k: string; o: string; n: string; t: string; s: number; e: number };
export type UploadedFile = { key: string; filename: string; contentType: string; size: number };

const ownerId = (email: string) => createHash("sha256").update(`webmail:${email}`).digest("hex").slice(0, 24);

function sign(payload: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", secret).update(`webmail-upload:${payload}`).digest("base64url");
}

function token(body: Body) {
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function readUploadToken(value: string, email: string): UploadedFile | null {
  const [payload, mac] = String(value).split(".");
  if (!payload || !mac) return null;
  const a = Buffer.from(sign(payload));
  const b = Buffer.from(mac);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString()) as Body;
    if (body.o !== ownerId(email) || body.e < Date.now() / 1000 || !body.k.startsWith(`incoming/webmail/${body.o}/`)) return null;
    return { key: body.k, filename: body.n, contentType: body.t, size: body.s };
  } catch {
    return null;
  }
}

function fileToken(email: string, key: string, name: string, type: string, size: number) {
  return token({ k: key, o: ownerId(email), n: name.slice(0, 200), t: (type || "application/octet-stream").slice(0, 100), s: size, e: Math.floor(Date.now() / 1000) + TTL_SECONDS });
}

/** Where the browser uploads a file, or null with local storage (then it sends the file to the app). */
export async function prepareMailUpload(email: string, file: { name: string; type: string; size: number }) {
  const target = await directUploadTarget(`incoming/webmail/${ownerId(email)}`, file.type);
  if (!target) return null;
  return { url: target.url, headers: target.headers, token: fileToken(email, target.key, file.name, file.type, file.size) };
}

/** Local storage: the file came to the app; store it in the same place a direct upload would. */
export async function storeMailUpload(email: string, file: { name: string; type: string; bytes: Buffer }) {
  const key = await putObject(file.bytes, { encrypt: false, contentType: file.type, prefix: `incoming/webmail/${ownerId(email)}` });
  return fileToken(email, key, file.name, file.type, file.bytes.length);
}

/** The uploaded files for these tokens (checking each really arrived and is the size it claimed). */
export async function loadMailUploads(email: string, tokens: string[]): Promise<(UploadedFile & { content: Buffer })[]> {
  const out = [];
  for (const t of tokens.slice(0, 30)) {
    const file = readUploadToken(t, email);
    if (!file) throw new Error("bad upload token");
    const size = await objectSize(file.key);
    if (size === null || size > MAIL_ATTACHMENT_LIMIT) throw new Error("upload missing");
    out.push({ ...file, size, content: await getObject(file.key, { encrypted: false }) });
  }
  return out;
}

export async function removeMailUploads(email: string, tokens: string[]) {
  for (const t of tokens) {
    const file = readUploadToken(t, email);
    if (file) await deleteObject(file.key).catch(() => undefined);
  }
}
