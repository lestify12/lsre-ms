import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { sql } from "kysely";
import { getDb, type Trx } from "./db";

/**
 * Outgoing mail goes through the mail_outbox table: it is written in the same transaction as the change
 * that needs it, then sent. Set SMTP_URL (smtps://user:pass@host:465) and MAIL_FROM to send for real.
 * Without SMTP_URL, development prints each message to the server log; production leaves it queued.
 */

export type OutgoingMail = { to: string; subject: string; text: string; purpose: string };

export async function enqueueMail(trx: Trx, mail: OutgoingMail) {
  await trx
    .insertInto("mailOutbox")
    .values({ toEmail: mail.to, subject: mail.subject, bodyText: mail.text, purpose: mail.purpose })
    .execute();
}

let transporter: Transporter | null = null;
function getTransporter(): Transporter | null {
  if (!process.env.SMTP_URL) return null;
  return (transporter ??= nodemailer.createTransport(process.env.SMTP_URL));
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
            await transport.sendMail({ from: process.env.MAIL_FROM, to: row.toEmail, subject: row.subject, text: row.bodyText });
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
