import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

/**
 * The webmail session lives only in the person's browser: an HttpOnly cookie holding their address and mailbox
 * password, encrypted and signed with AES-256-GCM under a key derived from AUTH_SECRET. Nothing is stored on the
 * server, so a leak of the database alone reveals no mailbox password (the one exception, also encrypted: a device
 * that turned on alerts while the app is closed, see ./push.ts). Signing out ends it; otherwise it lasts 12 hours, or
 * 30 days when the person ticks "Keep me signed in on this device". A password changed in cPanel ends it too: the
 * mail server then refuses the old one and the app asks to sign in again.
 */

export const MAIL_COOKIE = "lsre_mail";
const SESSION_HOURS = 12;
const REMEMBER_DAYS = 30;

export type MailSession = { email: string; password: string; name: string };

function key(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return Buffer.from(hkdfSync("sha256", secret, "lsre", "webmail-session-v1", 32));
}

function seal(data: MailSession & { exp: number }): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

function unseal(value: string): (MailSession & { exp: number }) | null {
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    const data = JSON.parse(text) as MailSession & { exp: number };
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export const getMailSession = cache(async (): Promise<MailSession | null> => {
  await io();
  const value = (await cookies()).get(MAIL_COOKIE)?.value;
  if (!value) return null;
  const data = unseal(value);
  return data ? { email: data.email, password: data.password, name: data.name } : null;
});

export async function requireMailSession(): Promise<MailSession> {
  const session = await getMailSession();
  if (!session) redirect(`${await mailBase()}/login`);
  return session;
}

export async function startMailSession(session: MailSession, remember = false) {
  const exp = Date.now() + (remember ? REMEMBER_DAYS * 24 : SESSION_HOURS) * 3_600_000;
  (await cookies()).set(MAIL_COOKIE, seal({ ...session, exp }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(exp),
  });
}

export async function endMailSession() {
  (await cookies()).delete(MAIL_COOKIE);
}

/**
 * Where the webmail pages are: "" on the webmail's own address (email.<domain>, where every path is the mail
 * app), "/webmail" anywhere else (e.g. crm.<domain>/webmail and local development).
 */
export async function mailBase(): Promise<string> {
  const { headers } = await import("next/headers");
  const h = await headers();
  return isMailHost(h.get("x-forwarded-host") ?? h.get("host")) ? "" : "/webmail";
}

export function isMailHost(host: string | null | undefined): boolean {
  return Boolean(host && /^(email|webmail-app)\./i.test(host));
}
