import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";

/**
 * File storage, behind a handful of functions. Two drivers:
 *
 * - local (default): a folder on the server's disk (STORAGE_DIR). Development, tests and the Docker setup.
 * - s3 (STORAGE_DRIVER=s3): an S3-compatible bucket. In production that is Supabase Storage through its S3
 *   protocol; any S3-compatible store works. Needed on Vercel, which has no lasting disk.
 *
 * Sensitive files are encrypted here, before they reach either driver, with AES-256-GCM:
 * [12-byte IV][16-byte tag][ciphertext]. The key (DOCUMENT_ENCRYPTION_KEY) is never stored with the files.
 */

export type StorageDriver = "local" | "s3";

export function storageDriver(): StorageDriver {
  if (process.env.STORAGE_DRIVER === "s3") return "s3";
  if (process.env.VERCEL) throw new Error("On Vercel, set STORAGE_DRIVER=s3 and the S3_* settings: there is no lasting disk");
  return "local";
}

/** The most an encrypted file may weigh where it has to pass through the app (Vercel caps responses at 4.5 MB). */
export function maxEncryptedBytes(): number {
  return storageDriver() === "s3" ? 4 * 1024 * 1024 : Number.POSITIVE_INFINITY;
}

// ---------------------------------------------------------------------------
// Encryption

function encryptionKey(): Buffer {
  const raw = process.env.DOCUMENT_ENCRYPTION_KEY;
  if (!raw) throw new Error("DOCUMENT_ENCRYPTION_KEY is not set");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("DOCUMENT_ENCRYPTION_KEY must be 32 bytes (base64)");
  return key;
}

function encrypt(bytes: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

function decrypt(body: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), body.subarray(0, 12));
  decipher.setAuthTag(body.subarray(12, 28));
  return Buffer.concat([decipher.update(body.subarray(28)), decipher.final()]);
}

// ---------------------------------------------------------------------------
// Local driver

function baseDir() {
  return path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR ?? "./storage");
}

function resolveKey(key: string) {
  const full = path.resolve(baseDir(), key);
  if (!full.startsWith(baseDir() + path.sep)) throw new Error("Invalid storage key");
  return full;
}

// ---------------------------------------------------------------------------
// S3 driver

let s3Client: AwsClient | null = null;

function s3() {
  const { S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_REGION || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error("STORAGE_DRIVER=s3 needs S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY");
  }
  s3Client ??= new AwsClient({
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    service: "s3",
    region: S3_REGION,
  });
  return { client: s3Client, base: `${S3_ENDPOINT.replace(/\/+$/, "")}/${encodeURIComponent(S3_BUCKET)}` };
}

function assertKey(key: string) {
  if (!/^[A-Za-z0-9/_-]+$/.test(key) || key.includes("..") || key.startsWith("/")) throw new Error("Invalid storage key");
}

function objectUrl(key: string) {
  assertKey(key);
  return `${s3().base}/${key}`;
}

async function s3Request(key: string, init: RequestInit & { allow404?: boolean }) {
  const res = await s3().client.fetch(objectUrl(key), init);
  if (!res.ok && !(init.allow404 && res.status === 404)) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`Storage ${init.method ?? "GET"} failed (${res.status}): ${detail}`);
  }
  return res;
}

/**
 * A signed address for one object. `stableFor` signs as of the start of the current window of that many
 * seconds, so the address stays the same within the window and browsers can cache what it points to.
 */
async function presign(
  key: string,
  method: "GET" | "PUT",
  expiresIn: number,
  params: Record<string, string> = {},
  stableFor = 0,
) {
  const url = new URL(objectUrl(key));
  url.searchParams.set("X-Amz-Expires", String(expiresIn));
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const now = Date.now();
  const at = stableFor > 0 ? now - (now % (stableFor * 1000)) : now;
  const datetime = new Date(at).toISOString().replace(/[:-]|\.\d{3}/g, "");
  const signed = await s3().client.sign(url.toString(), { method, aws: { signQuery: true, datetime } });
  return signed.url;
}

// ---------------------------------------------------------------------------
// The functions the rest of the app uses

function newKey(prefix?: string) {
  const now = new Date();
  const dated = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
  return prefix ? `${prefix}/${dated}` : dated;
}

async function writeObject(key: string, body: Buffer, contentType: string) {
  if (storageDriver() === "s3") {
    await s3Request(key, { method: "PUT", body: new Uint8Array(body), headers: { "Content-Type": contentType } });
    return;
  }
  const full = resolveKey(key);
  await mkdir(/*turbopackIgnore: true*/ path.dirname(full), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ full, body);
}

async function readObject(key: string): Promise<Buffer> {
  if (storageDriver() === "s3") return Buffer.from(await (await s3Request(key, { method: "GET" })).arrayBuffer());
  return readFile(/*turbopackIgnore: true*/ resolveKey(key));
}

/** Stores a file and returns its key. Encrypted files are stored as opaque bytes. */
export async function putObject(bytes: Buffer, options: { encrypt: boolean; contentType?: string; prefix?: string }): Promise<string> {
  const key = newKey(options.prefix);
  if (options.encrypt) await writeObject(key, encrypt(bytes), "application/octet-stream");
  else await writeObject(key, bytes, options.contentType || "application/octet-stream");
  return key;
}

export async function getObject(key: string, options: { encrypted: boolean }): Promise<Buffer> {
  const body = await readObject(key);
  return options.encrypted ? decrypt(body) : body;
}

export async function deleteObject(key: string): Promise<void> {
  if (storageDriver() === "s3") {
    await s3Request(key, { method: "DELETE", allow404: true });
    return;
  }
  await rm(/*turbopackIgnore: true*/ resolveKey(key), { force: true });
}

/** Size of a stored object in bytes, or null if there is none. */
export async function objectSize(key: string): Promise<number | null> {
  if (storageDriver() === "s3") {
    const res = await s3Request(key, { method: "HEAD", allow404: true });
    if (res.status === 404) return null;
    return Number(res.headers.get("content-length") ?? 0);
  }
  try {
    return (await stat(/*turbopackIgnore: true*/ resolveKey(key))).size;
  } catch {
    return null;
  }
}

/** Keys under `prefix` last written before `before` (S3 driver; the local driver never holds temporary uploads). */
export async function listOldObjects(prefix: string, before: Date): Promise<string[]> {
  if (storageDriver() !== "s3") return [];
  const { client, base } = s3();
  const keys: string[] = [];
  let token: string | null = null;
  do {
    const url = new URL(`${base}/`);
    url.searchParams.set("list-type", "2");
    url.searchParams.set("prefix", prefix);
    if (token) url.searchParams.set("continuation-token", token);
    const res = await client.fetch(url.toString());
    if (!res.ok) throw new Error(`Storage list failed (${res.status})`);
    const xml = await res.text();
    for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = /<Key>([^<]*)<\/Key>/.exec(item)?.[1];
      const modified = /<LastModified>([^<]*)<\/LastModified>/.exec(item)?.[1];
      if (key && modified && new Date(modified) < before) keys.push(key);
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (/<NextContinuationToken>([^<]*)</.exec(xml)?.[1] ?? null) : null;
  } while (token);
  return keys;
}

/**
 * A place a browser can upload one file to directly, without passing through the app (S3 driver only; the
 * local driver returns null and the file goes with the form as before).
 */
export async function directUploadTarget(prefix: string, contentType: string, expiresIn = 600) {
  if (storageDriver() !== "s3") return null;
  const key = newKey(prefix);
  // Only the address is signed, not the content: the app checks each file again when the form uses it.
  return { key, url: await presign(key, "PUT", expiresIn), headers: { "Content-Type": contentType || "application/octet-stream" } };
}

/**
 * Answers a request for a stored file. With the S3 driver an unencrypted file is a redirect to a short-lived
 * signed address, so the file never passes through the app; encrypted files are always decrypted here.
 */
export async function fileResponse(file: {
  key: string;
  encrypted: boolean;
  mimeType: string;
  fileName?: string;
  cacheControl: string;
}): Promise<Response> {
  const disposition = file.fileName ? `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` : "inline";
  if (!file.encrypted && storageDriver() === "s3") {
    // Signed for 2 hours as of the start of the hour: the same address all hour (so browsers cache the file),
    // and always at least an hour of validity left, longer than the redirect itself may be cached.
    const url = await presign(
      file.key,
      "GET",
      2 * 3600,
      { "response-content-type": file.mimeType, "response-content-disposition": disposition },
      3600,
    );
    const scope = file.cacheControl.startsWith("public") ? "public" : "private";
    const cacheControl = file.cacheControl.includes("no-store") ? "private, no-store" : `${scope}, max-age=600`;
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": cacheControl } });
  }
  const bytes = await getObject(file.key, { encrypted: file.encrypted });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": disposition,
      "Cache-Control": file.cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Largest piece one ranged answer carries: well under the 4.5 MB a Vercel function may send. */
const RANGE_CHUNK = 2 * 1024 * 1024;

/**
 * Serves a stored file from this site's own address, in pieces of at most 2 MB, for media players that ask for byte
 * ranges. Needed where the browser must treat the sound as same-site (the call player's Louder switch).
 */
export async function rangeResponse(file: { key: string; mimeType: string }, rangeHeader: string | null): Promise<Response> {
  const m = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader ?? "");
  const start = m ? Number(m[1]) : 0;
  const end = m && m[2] ? Math.min(Number(m[2]), start + RANGE_CHUNK - 1) : start + RANGE_CHUNK - 1;
  const headers: Record<string, string> = {
    "Content-Type": file.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (storageDriver() === "s3") {
    const url = await presign(file.key, "GET", 300);
    const upstream = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
    if (upstream.status === 416) return new Response(null, { status: 416, headers });
    if (!upstream.ok) return new Response(null, { status: 404 });
    const range = upstream.headers.get("content-range");
    if (range) headers["Content-Range"] = range;
    return new Response(upstream.body, { status: upstream.status === 206 ? 206 : 200, headers });
  }
  const bytes = await getObject(file.key, { encrypted: false });
  if (start >= bytes.length) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${bytes.length}` } });
  const last = Math.min(end, bytes.length - 1);
  headers["Content-Range"] = `bytes ${start}-${last}/${bytes.length}`;
  return new Response(new Uint8Array(bytes.subarray(start, last + 1)), { status: 206, headers });
}
