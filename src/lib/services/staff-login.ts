import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { sql } from "kysely";
import type { Locale } from "@/i18n/config";
import { fmt } from "@/i18n/config";
import { getMessages } from "@/i18n/messages";
import { getDb } from "../db";
import { signInCodeEmail } from "../email-html";
import { enqueueMail, mailConfigured } from "../mail";

/**
 * Staff sign-in by a 6-digit code sent to their work email, for a company whose mail is not on Microsoft 365
 * or Google Workspace (e.g. cPanel). Only users an administrator has created, and who are active, get a code.
 *
 * Limits, so a code can't be guessed: a code works once, for EMAIL_CODE_MINUTES, and allows ATTEMPTS_PER_CODE
 * tries; only the newest code of a user counts; at most CODES_PER_15_MIN codes per user every 15 minutes; and
 * after FAILED_PER_DAY wrong codes in 24 hours, sign-in by code stops for that user until the day has passed.
 */

export const EMAIL_CODE_MINUTES = 10;
const CODES_PER_15_MIN = 3;
const ATTEMPTS_PER_CODE = 5;
const FAILED_PER_DAY = 20;

/** On when mail can be sent (SMTP_HOST or SMTP_URL), or in development (codes are printed to the server log). */
export function emailCodeEnabled(): boolean {
  return mailConfigured() || process.env.NODE_ENV !== "production";
}

function codeHash(userId: string, code: string): string {
  const key = process.env.AUTH_SECRET;
  if (!key) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", key).update(`${userId}:${code}`).digest("hex");
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Digits only, so "123 456" or a pasted code with spaces still works. */
export function normalizeCode(value: string): string {
  return value.replace(/\D/g, "");
}

async function failedInLastDay(userId: string, db = getDb()): Promise<number> {
  const row = await db
    .selectFrom("staffLoginCodes")
    .select((eb) => eb.fn.coalesce(eb.fn.sum<string>("attempts"), sql<string>`0`).as("n"))
    .where("userId", "=", userId)
    .where("createdAt", ">", sql<Date>`now() - interval '24 hours'`)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

/**
 * Queues a sign-in code for the address, if it belongs to an active user and the limits allow. Says nothing
 * about which (the page shows the same message either way), so the form can't be used to find staff emails.
 */
export async function requestStaffCode(emailInput: string, locale: Locale): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!email.includes("@") || email.length > 200) return;
  await getDb()
    .transaction()
    .execute(async (trx) => {
      const user = await trx
        .selectFrom("users")
        .select(["id", "fullName"])
        .where("email", "=", email)
        .where("isActive", "=", true)
        .forUpdate()
        .executeTakeFirst();
      if (!user) return;
      const recent = await trx
        .selectFrom("staffLoginCodes")
        .select((eb) => eb.fn.countAll<string>().as("n"))
        .where("userId", "=", user.id)
        .where("createdAt", ">", sql<Date>`now() - interval '15 minutes'`)
        .executeTakeFirstOrThrow();
      if (Number(recent.n) >= CODES_PER_15_MIN) return;
      if ((await failedInLastDay(user.id, trx)) >= FAILED_PER_DAY) return;

      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      await trx
        .insertInto("staffLoginCodes")
        .values({ userId: user.id, codeHash: codeHash(user.id, code), expiresAt: new Date(Date.now() + EMAIL_CODE_MINUTES * 60_000) })
        .execute();
      const m = getMessages(locale).auth;
      const firstName = user.fullName.trim().split(/\s+/)[0] || user.fullName;
      const vars = { name: user.fullName, firstName, code, minutes: EMAIL_CODE_MINUTES };
      await enqueueMail(trx, {
        to: email,
        subject: fmt(m.codeMailSubject, vars),
        text: fmt(m.codeMailBody, vars),
        html: signInCodeEmail({
          heading: m.codeMailHeading,
          greeting: fmt(m.codeMailGreeting, vars),
          intro: m.codeMailIntro,
          code,
          expiry: fmt(m.codeMailExpiry, vars),
          securityTitle: m.codeMailSecurityTitle,
          security: m.codeMailIgnore,
          company: m.codeMailCompany,
          rtl: locale === "ar",
        }),
        purpose: "staff_login",
      });
    });
}

/**
 * Checks a code and uses it up. Returns the user when it is right, otherwise null (and counts the attempt).
 * Only the user's newest code is accepted.
 */
export async function verifyStaffCode(
  emailInput: string,
  codeInput: string,
): Promise<{ id: string; email: string; fullName: string } | null> {
  const email = normalizeEmail(emailInput);
  const code = normalizeCode(codeInput);
  if (!email || code.length !== 6) return null;
  return getDb()
    .transaction()
    .execute(async (trx) => {
      const user = await trx
        .selectFrom("users")
        .select(["id", "email", "fullName"])
        .where("email", "=", email)
        .where("isActive", "=", true)
        .executeTakeFirst();
      if (!user) return null;
      const latest = await trx
        .selectFrom("staffLoginCodes")
        .select(["id", "codeHash", "attempts", "usedAt", "expiresAt"])
        .where("userId", "=", user.id)
        .orderBy("createdAt", "desc")
        .limit(1)
        .forUpdate()
        .executeTakeFirst();
      if (!latest || latest.usedAt || new Date(latest.expiresAt).getTime() <= Date.now()) return null;
      if (latest.attempts >= ATTEMPTS_PER_CODE) return null;
      if ((await failedInLastDay(user.id, trx)) >= FAILED_PER_DAY) return null;

      const expected = Buffer.from(latest.codeHash, "hex");
      const given = Buffer.from(codeHash(user.id, code), "hex");
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
        await trx.updateTable("staffLoginCodes").set({ attempts: latest.attempts + 1 }).where("id", "=", latest.id).execute();
        return null;
      }
      await trx.updateTable("staffLoginCodes").set({ usedAt: sql`now()` }).where("id", "=", latest.id).execute();
      return user;
    });
}

/** Daily: drops codes older than two days (the 24-hour limit only looks back one). */
export async function purgeOldStaffCodes(): Promise<number> {
  const res = await getDb()
    .deleteFrom("staffLoginCodes")
    .where("createdAt", "<", sql<Date>`now() - interval '2 days'`)
    .executeTakeFirst();
  return Number(res.numDeletedRows);
}
