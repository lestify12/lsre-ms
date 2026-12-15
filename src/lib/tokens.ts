import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Constant-time check of a shared secret from the environment. False when the secret is not configured. */
export function matchesSecret(given: string | null | undefined, envName: string): boolean {
  const expected = process.env[envName];
  if (!expected || !given) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Absolute base URL of the app, for links in feeds. */
export function publicBaseUrl(request: Request): string {
  return (process.env.PUBLIC_BASE_URL ?? new URL(request.url).origin).replace(/\/$/, "");
}

/** Absolute base URL of the app for links in emails, from PUBLIC_BASE_URL or the current request's host. */
export async function appBaseUrl(): Promise<string> {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const { headers } = await import("next/headers");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** A random URL-safe token and the SHA-256 hash stored in its place. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
