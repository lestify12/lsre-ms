import "server-only";
import { sql } from "kysely";
import { getDb } from "../db";
import { allowedAddress, webmailConfig } from "./config";
import { MailAuthError, MailUnavailableError, verifyMailLogin } from "./mailbox";

/**
 * Webmail sign-in. The mail server checks the password; this adds limits so the page can't be used to guess
 * passwords: after FAILS_PER_ADDRESS wrong passwords for one address, or FAILS_PER_IP from one network address,
 * in 15 minutes, sign-in is refused for the rest of that window (without even asking the mail server).
 */

const FAILS_PER_ADDRESS = 8;
const FAILS_PER_IP = 30;

export type LoginResult = { ok: true; email: string } | { ok: false; reason: "invalid" | "locked" | "unavailable" | "not_allowed" };

async function recentFailures(column: "email" | "ip", value: string): Promise<number> {
  const row = await getDb()
    .selectFrom("webmailLoginFailures")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where(column, "=", value)
    .where("createdAt", ">", sql<Date>`now() - interval '15 minutes'`)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function mailLogin(emailInput: string, password: string, ip: string): Promise<LoginResult> {
  const email = emailInput.trim().toLowerCase();
  if (!webmailConfig().enabled) return { ok: false, reason: "unavailable" };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !password || email.length > 200 || password.length > 500) {
    return { ok: false, reason: "invalid" };
  }
  if (!allowedAddress(email)) return { ok: false, reason: "not_allowed" };
  if ((await recentFailures("email", email)) >= FAILS_PER_ADDRESS || (await recentFailures("ip", ip)) >= FAILS_PER_IP) {
    return { ok: false, reason: "locked" };
  }
  try {
    await verifyMailLogin(email, password);
    return { ok: true, email };
  } catch (err) {
    if (err instanceof MailAuthError) {
      await getDb().insertInto("webmailLoginFailures").values({ email, ip }).execute();
      return { ok: false, reason: "invalid" };
    }
    if (err instanceof MailUnavailableError) return { ok: false, reason: "unavailable" };
    throw err;
  }
}

/** Daily: forget failures older than a day. */
export async function purgeWebmailFailures(): Promise<number> {
  const res = await getDb()
    .deleteFrom("webmailLoginFailures")
    .where("createdAt", "<", sql<Date>`now() - interval '1 day'`)
    .executeTakeFirst();
  return Number(res.numDeletedRows);
}
