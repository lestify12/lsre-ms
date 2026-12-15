import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { sql } from "kysely";
import { getDb, type Trx } from "./db";
import { textEmailHtml } from "./email-html";

/**
 * Outgoing mail goes through the mail_outbox table: it is written in the same transaction as the change
 * that needs it, then sent. Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASSWORD (or one SMTP_URL,
 * smtps://user:pass@host:465) and MAIL_FROM to send for real. Without them, development prints each message to the server log; production leaves it queued.
 */

/** `html` is optional: without it, the text is sent in the standard layout too (see email-html.ts). */
export type OutgoingMail = { to: string; subject: string; text: string; html?: string; purpose: string };

export async function enqueueMail(trx: Trx, mail: OutgoingMail) {
  await trx
    .insertInto("mailOutbox")
    .values({ toEmail: mail.to, subject: mail.subject, bodyText: mail.text, bodyHtml: mail.html ?? null, purpose: mail.purpose })
    .execute();
}

/** Mail can be sent: SMTP_HOST (with SMTP_USER and SMTP_PASSWORD) or SMTP_URL is set. */
export function mailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST || process.env.SMTP_URL);
}

// Give up quickly on an unreachable server, so a person waiting for a sign-in code isn't left hanging.
const TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };

let transporter: Transporter | null = null;
function getTransporter(): Transporter | null {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST?.trim();
  if (host) {
    // Separate settings, so a password with symbols needs no encoding. Port 465 is TLS from the start;
    // 587 (or 25) upgrades with STARTTLS.
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER.trim(), pass: process.env.SMTP_PASSWORD ?? "" } : undefined,
      ...TIMEOUTS,
    });
  } else if (process.env.SMTP_URL) {
    transporter = nodemailer.createTransport({ url: process.env.SMTP_URL, ...TIMEOUTS });
  }
  return transporter;
}

const MAX_ATTEMPTS = 5;

/** Sends queued mail. Safe to call often and from several places: each row is claimed with SKIP LOCKED. */
export async function sendPendingMail(limit = 20): Promise<{ sent: number; failed: number }> {
  const transport = getTransporter();
  const devLog = !transport && process.env.NODE_ENV !== "production";
  if (!transport && !devLog) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < limit; i++) {
    const done = await getDb()
      .transaction()
      .execute(async (trx) => {
        const row = await trx
          .selectFrom("mailOutbox")
          .selectAll()
          .where("sentAt", "is", null)
          .where("attempts", "<", MAX_ATTEMPTS)
          .orderBy("createdAt")
          .limit(1)
          .forUpdate()
          .skipLocked()
          .executeTakeFirst();
        if (!row) return null;
        try {
          if (transport) {
            await transport.sendMail({
              from: process.env.MAIL_FROM,
              to: row.toEmail,
              subject: row.subject,
              text: row.bodyText,
              html: row.bodyHtml ?? textEmailHtml(row.subject, row.bodyText),
            });
          } else {
            console.info(`[mail] to=${row.toEmail} subject=${JSON.stringify(row.subject)}\n${row.bodyText}`);
          }
          await trx.updateTable("mailOutbox").set({ sentAt: sql`now()`, attempts: row.attempts + 1, lastError: null }).where("id", "=", row.id).execute();
          return "sent" as const;
        } catch (err) {
          await trx
            .updateTable("mailOutbox")
            .set({ attempts: row.attempts + 1, lastError: String(err instanceof Error ? err.message : err).slice(0, 500) })
            .where("id", "=", row.id)
            .execute();
          return "failed" as const;
        }
      });
    if (!done) break;
    if (done === "sent") sent++;
    else failed++;
  }
  return { sent, failed };
}
