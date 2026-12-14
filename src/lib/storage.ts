import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Document storage. Development uses a local folder (STORAGE_DIR).
 * Production should swap this for S3 in a UAE region (me-central-1) behind the same two functions.
 * Sensitive files are encrypted with AES-256-GCM: [12-byte IV][16-byte tag][ciphertext].
 */

function baseDir() {
  return path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR ?? "./storage");
}

function encryptionKey(): Buffer {
  const raw = process.env.DOCUMENT_ENCRYPTION_KEY;
  if (!raw) throw new Error("DOCUMENT_ENCRYPTION_KEY is not set");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("DOCUMENT_ENCRYPTION_KEY must be 32 bytes (base64)");
  return key;
}

function resolveKey(key: string) {
  const full = path.resolve(baseDir(), key);
  if (!full.startsWith(baseDir() + path.sep)) throw new Error("Invalid storage key");
  return full;
}

export async function putObject(bytes: Buffer, options: { encrypt: boolean }): Promise<string> {
  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
  let body = bytes;
  if (options.encrypt) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
    body = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
  }
  const full = resolveKey(key);
  await mkdir(/*turbopackIgnore: true*/ path.dirname(full), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ full, body);
  return key;
}

export async function getObject(key: string, options: { encrypted: boolean }): Promise<Buffer> {
  const body = await readFile(/*turbopackIgnore: true*/ resolveKey(key));
  if (!options.encrypted) return body;
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), body.subarray(0, 12));
  decipher.setAuthTag(body.subarray(12, 28));
  return Buffer.concat([decipher.update(body.subarray(28)), decipher.final()]);
}
