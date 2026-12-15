import "server-only";
import { sendNotification, type PushSubscription } from "web-push";
import { getDb } from "../db";
import { openSecret, sealSecret, vapidKeys } from "../push-keys";
import { checkNewMail, MailAuthError, type MessageSummary } from "./mailbox";
import type { MailSession } from "./session";

/**
 * Phone alerts for new email while the mail app is closed. A device that turns them on is stored with its push
 * subscription and the mailbox password (encrypted under a key derived from AUTH_SECRET). Every minute the cron
 * job checks each mailbox's Inbox once and pushes the new, unread emails to that person's devices.
 *
 * - A password the mail server refuses stops checking that mailbox at once (stopped = 'password'), so cPanel
 *   never sees repeated failed logins; signing in again with the new password starts it again.
 * - A device the push service says is gone (404/410) is removed.
 * - Turning alerts off or signing out on the device removes its row, and with it the stored password.
 */

const PURPOSE = "webmail-push-v1";
const MAX_SINGLE = 3; // more new emails than this in one check: one summary alert instead
const CONCURRENCY = 4;
const BUDGET_MS = 50_000;

export type PushKeys = { endpoint: string; p256dh: string; auth: string };

export function validPushKeys(value: unknown): PushKeys | null {
  const v = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof v?.endpoint === "string" ? v.endpoint : "";
  const p256dh = typeof v?.keys?.p256dh === "string" ? v.keys.p256dh : "";
  const auth = typeof v?.keys?.auth === "string" ? v.keys.auth : "";
  if (!/^https:\/\/[^\s]{8,2000}$/.test(endpoint) || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint, p256dh, auth };
}

export async function pushStatus(email: string, endpoint: string) {
  const row = await getDb()
    .selectFrom("webmailPush")
    .select(["stopped"])
    .where("endpoint", "=", endpoint)
    .where("email", "=", email)
    .executeTakeFirst();
  return { on: Boolean(row), stopped: row?.stopped ?? null };
}

/** Turns alerts on for this device, starting from the newest email now in the Inbox. */
export async function subscribeMailPush(session: MailSession, keys: PushKeys, base: string) {
  const { latestUid } = await checkNewMail(session, 0);
  const secret = sealSecret(session.password, PURPOSE);
  await getDb()
    .insertInto("webmailPush")
    .values({ email: session.email, endpoint: keys.endpoint, p256dh: keys.p256dh, auth: keys.auth, secret, base, lastUid: latestUid })
    .onConflict((oc) =>
      oc.column("endpoint").doUpdateSet({
        email: session.email,
        p256dh: keys.p256dh,
        auth: keys.auth,
        secret,
        base,
        lastUid: latestUid,
        failures: 0,
        stopped: null,
        updatedAt: new Date(),
      }),
    )
    .execute();
}

export async function unsubscribeMailPush(email: string, endpoint: string) {
  await getDb().deleteFrom("webmailPush").where("endpoint", "=", endpoint).where("email", "=", email).execute();
}

/** After a successful sign-in: keep the stored password current and start alerts again if it had been refused. */
export async function refreshPushPassword(email: string, password: string) {
  const db = getDb();
  const rows = await db.selectFrom("webmailPush").select(["id"]).where("email", "=", email).execute();
  if (!rows.length) return;
  await db
    .updateTable("webmailPush")
    .set({ secret: sealSecret(password, PURPOSE), stopped: null, failures: 0, updatedAt: new Date() })
    .where("email", "=", email)
    .execute();
}

export function alertFor(fresh: MessageSummary[], base: string, unread: number) {
  const badge = unread;
  if (fresh.length > MAX_SINGLE) {
    const names = [...new Set(fresh.map((m) => m.from?.name || m.from?.address || "").filter(Boolean))].slice(0, 3);
    return [
      {
        title: `${fresh.length} new emails`,
        body: names.length ? `From ${names.join(", ")}` : "",
        tag: "mail-summary",
        url: `${base}/INBOX`,
        icon: "/icons/mail-192.png",
        badge,
      },
    ];
  }
  return fresh.map((m) => ({
    title: m.from?.name || m.from?.address || "New email",
    body: [m.subject || "(no subject)", m.preview].filter(Boolean).join("\n").slice(0, 240),
    tag: `mail-${m.uid}`,
    url: `${base}/INBOX/${m.uid}`,
    icon: "/icons/mail-192.png",
    badge,
  }));
}

type Row = { id: string; email: string; endpoint: string; p256dh: string; auth: string; secret: string; base: string; lastUid: number; failures: number };

async function checkMailbox(email: string, rows: Row[], keys: NonNullable<Awaited<ReturnType<typeof vapidKeys>>>) {
  const db = getDb();
  const result = { sent: 0, failed: 0, stopped: 0 };
  const password = openSecret(rows[0].secret, PURPOSE);
  if (!password) {
    await db.updateTable("webmailPush").set({ stopped: "password", updatedAt: new Date() }).where("email", "=", email).execute();
    result.stopped = rows.length;
    return result;
  }
  const since = Math.min(...rows.map((r) => r.lastUid));
  let check: Awaited<ReturnType<typeof checkNewMail>>;
  try {
    check = await checkNewMail({ email, password, name: "" }, since);
  } catch (err) {
    if (err instanceof MailAuthError) {
      await db.updateTable("webmailPush").set({ stopped: "password", updatedAt: new Date() }).where("email", "=", email).execute();
      result.stopped = rows.length;
    } else {
      await db
        .updateTable("webmailPush")
        .set((eb) => ({ failures: eb("failures", "+", 1), lastCheckAt: new Date() }))
        .where("email", "=", email)
        .execute();
    }
    return result;
  }
  const unread = check.folders.find((f) => f.role === "inbox")?.unseen ?? 0;
  for (const row of rows) {
    // A rebuilt mailbox numbers emails from 1 again: start over from its newest.
    const fresh = check.latestUid < row.lastUid ? [] : check.fresh.filter((m) => m.uid > row.lastUid).sort((a, b) => a.uid - b.uid);
    const subscription: PushSubscription = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
    let gone = false;
    for (const alert of alertFor(fresh, row.base, unread)) {
      try {
        await sendNotification(subscription, JSON.stringify(alert), {
          vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: 60 * 60,
          urgency: "high",
          timeout: 10_000,
        });
        result.sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        result.failed++;
        if (status === 404 || status === 410) {
          gone = true;
          break;
        }
      }
    }
    if (gone) {
      await db.deleteFrom("webmailPush").where("id", "=", row.id).execute();
      continue;
    }
    await db
      .updateTable("webmailPush")
      .set({ lastUid: check.latestUid, lastCheckAt: new Date(), failures: 0, ...(fresh.length ? { lastSentAt: new Date() } : {}) })
      .where("id", "=", row.id)
      .execute();
  }
  return result;
}

/** The cron job: checks every mailbox with alerts on, a few at a time, for up to ~50 seconds. */
export async function runMailPush() {
  const started = Date.now();
  const summary = { job: "mail", at: new Date().toISOString(), mailboxes: 0, sent: 0, failed: 0, stopped: 0, ms: 0 };
  const keys = await vapidKeys().catch(() => null);
  if (!keys) return { ...summary, ms: Date.now() - started };
  const rows = await getDb()
    .selectFrom("webmailPush")
    .select(["id", "email", "endpoint", "p256dh", "auth", "secret", "base", "lastUid", "failures"])
    .where("stopped", "is", null)
    .orderBy("lastCheckAt", (ob) => ob.asc().nullsFirst())
    .execute();
  const byEmail = new Map<string, Row[]>();
  for (const row of rows) byEmail.set(row.email, [...(byEmail.get(row.email) ?? []), row]);
  const queue = [...byEmail.entries()];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (Date.now() - started > BUDGET_MS) return;
      const r = await checkMailbox(next[0], next[1], keys).catch(() => ({ sent: 0, failed: 1, stopped: 0 }));
      summary.mailboxes++;
      summary.sent += r.sent;
      summary.failed += r.failed;
      summary.stopped += r.stopped;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { ...summary, ms: Date.now() - started };
}
