import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { DomainError } from "./errors";
import { deleteObject, directUploadTarget, getObject, objectSize } from "./storage";

/**
 * Direct uploads. Where requests to the app are size-capped (Vercel: 4.5 MB), the browser uploads each file
 * straight to storage first and sends the form with a signed token in its place (field name + UPLOAD_SUFFIX).
 * formAction() turns the tokens back into File objects before validation, so actions and services are unchanged.
 * With the local storage driver nothing of this is used: files go with the form as before.
 */

export const UPLOAD_SUFFIX = "__upload";
/** The largest file any form accepts (documents); each service applies its own, smaller limit too. */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 30;
const TOKEN_TTL_SECONDS = 3600;

type TokenBody = { k: string; u: string; n: string; t: string; s: number; e: number };

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is not set");
  return value;
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(`upload:${payload}`).digest("base64url");
}

function encodeToken(body: TokenBody) {
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function decodeToken(token: string, userId: string): TokenBody | null {
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString()) as TokenBody;
    if (body.u !== userId || body.e < Date.now() / 1000 || !body.k.startsWith(`incoming/${userId}/`)) return null;
    return body;
  } catch {
    return null;
  }
}

export type UploadRequest = { name: string; type: string; size: number };

/**
 * Where to upload each file, or null when this installation takes files with the form (local storage).
 * Throws "file_too_large" for a file over MAX_UPLOAD_BYTES.
 */
export async function prepareDirectUploads(userId: string, files: UploadRequest[]) {
  const targets = [];
  for (const file of files) {
    const target = await directUploadTarget(`incoming/${userId}`, file.type);
    if (!target) return null;
    targets.push({
      url: target.url,
      headers: target.headers,
      token: encodeToken({
        k: target.key,
        u: userId,
        n: file.name.slice(0, 200),
        t: file.type.slice(0, 100),
        s: file.size,
        e: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
      }),
    });
  }
  return targets;
}

/**
 * Replaces upload tokens in a submitted form with the uploaded files. Adds each temporary storage key to `keys`
 * (even when it then fails), for the caller to delete once the action has stored what it keeps. Invalid, foreign
 * or expired tokens are an error.
 */
export async function resolveDirectUploads(formData: FormData, userId: string, keys: string[]): Promise<void> {
  const entries = [...formData.entries()].filter(([key]) => key.endsWith(UPLOAD_SUFFIX));
  if (entries.length === 0) return;
  if (entries.length > MAX_UPLOAD_FILES) throw new DomainError("invalid_input");
  for (const [field] of entries) formData.delete(field);
  for (const [field, value] of entries) {
    const body = typeof value === "string" ? decodeToken(value, userId) : null;
    if (!body) throw new DomainError("invalid_input");
    keys.push(body.k);
    const size = await objectSize(body.k);
    if (size === null) throw new DomainError("upload_failed");
    if (size > MAX_UPLOAD_BYTES || size > body.s) throw new DomainError("file_too_large");
    const bytes = await getObject(body.k, { encrypted: false });
    formData.append(field.slice(0, -UPLOAD_SUFFIX.length), new File([new Uint8Array(bytes)], body.n, { type: body.t }));
  }
}

export async function discardUploads(keys: string[]) {
  await Promise.all(keys.map((key) => deleteObject(key).catch(() => undefined)));
}
