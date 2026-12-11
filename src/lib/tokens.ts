import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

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
