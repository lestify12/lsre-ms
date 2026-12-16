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
 * Several mailboxes can be signed in on one browser (one in use at a time, switched from the account menu);
 * each keeps its own expiry.
 */

export const MAIL_COOKIE = "lsre_mail";
const SESSION_HOURS = 12;
const REMEMBER_DAYS = 30;
/** Mailboxes one browser can be signed in to at once (the cookie holds them all; browsers cap a cookie at 4 KB). */
export const MAX_MAIL_ACCOUNTS = 5;

export type MailSession = { email: string; password: string; name: string };
type StoredAccount = MailSession & { exp: number };
type Stored = { v: 2; active: string; accounts: StoredAccount[] };

function key(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return Buffer.from(hkdfSync("sha256", secret, "lsre", "webmail-session-v1", 32));
}

function seal(data: Stored): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** The signed-in mailboxes still valid, the active one first if it is. Reads the earlier one-account cookie too. */
function unseal(value: string): Stored | null {
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    const data = JSON.parse(text) as Stored | StoredAccount;
    const stored: Stored = "v" in data ? data : { v: 2, active: data.email, accounts: [data] };
    const now = Date.now();
    const accounts = stored.accounts.filter((a) => a.exp > now);
    if (accounts.length === 0) return null;
    const active = accounts.some((a) => a.email === stored.active) ? stored.active : accounts[0].email;
    return { v: 2, active, accounts };
  } catch {
    return null;
  }
}

const readStored = cache(async (): Promise<Stored | null> => {
  await io();
  const value = (await cookies()).get(MAIL_COOKIE)?.value;
  return value ? unseal(value) : null;
});

async function writeStored(data: Stored | null) {
  const jar = await cookies();
  if (!data || data.accounts.length === 0) {
    jar.delete(MAIL_COOKIE);
    return;
  }
  const exp = Math.max(...data.accounts.map((a) => a.exp));
  jar.set(MAIL_COOKIE, seal(data), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(exp),
  });
}

/** The mailbox in use. */
export const getMailSession = cache(async (): Promise<MailSession | null> => {
  const data = await readStored();
  const a = data?.accounts.find((x) => x.email === data.active);
  return a ? { email: a.email, password: a.password, name: a.name } : null;
});

/** Every mailbox signed in on this browser (no passwords), for the account switcher. */
export async function getMailAccounts(): Promise<{ email: string; name: string; active: boolean }[]> {
  const data = await readStored();
  return (data?.accounts ?? []).map((a) => ({ email: a.email, name: a.name, active: a.email === data?.active }));
}

/** The other mailboxes signed in on this browser, with their passwords: server only, for their unread counts. */
export async function getOtherMailSessions(): Promise<MailSession[]> {
  const data = await readStored();
  return (data?.accounts ?? []).filter((a) => a.email !== data?.active).map((a) => ({ email: a.email, password: a.password, name: a.name }));
}

export async function requireMailSession(): Promise<MailSession> {
  const session = await getMailSession();
  if (!session) redirect(`${await mailBase()}/login`);
  return session;
}

/**
 * Signs a mailbox in and makes it the one in use. Mailboxes already signed in on this browser stay (up to
 * MAX_MAIL_ACCOUNTS; adding one more drops the one used longest ago).
 */
export async function startMailSession(session: MailSession, remember = false) {
  const exp = Date.now() + (remember ? REMEMBER_DAYS * 24 : SESSION_HOURS) * 3_600_000;
  const current = await readStored();
  const others = (current?.accounts ?? []).filter((a) => a.email !== session.email);
  // The list is kept most recently used last, so the oldest is first to go.
  const accounts = [...others, { ...session, exp }].slice(-MAX_MAIL_ACCOUNTS);
  await writeStored({ v: 2, active: session.email, accounts });
}

/** Switches to another signed-in mailbox. False if it is not signed in here (or has expired). */
export async function switchMailSession(email: string): Promise<boolean> {
  const current = await readStored();
  const target = current?.accounts.find((a) => a.email === email);
  if (!current || !target) return false;
  const accounts = [...current.accounts.filter((a) => a.email !== email), target];
  await writeStored({ v: 2, active: email, accounts });
  return true;
}

/** Signs out the mailbox in use (or all). Returns the mailbox now in use, if another is still signed in. */
export async function endMailSession(all = false): Promise<string | null> {
  const current = await readStored();
  if (!current || all) {
    await writeStored(null);
    return null;
  }
  const accounts = current.accounts.filter((a) => a.email !== current.active);
  const next = accounts.at(-1)?.email ?? null;
  await writeStored(next ? { v: 2, active: next, accounts } : null);
  return next;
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
