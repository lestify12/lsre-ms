import "server-only";
import { sql } from "kysely";
import { sendNotification } from "web-push";
import { vapidKeys } from "./push-keys";
import type { Locale } from "@/i18n/config";
import { fmt } from "@/i18n/config";
import { getMessages } from "@/i18n/messages";
import type { NotificationKind } from "./db-types";
import { getDb, type Trx } from "./db";
import { formatAed, formatDay } from "./format";
import { enqueueMail } from "./mail";

/**
 * Staff notifications (SPEC phase 4). Every notification shows in the app; each person chooses per kind
 * whether it is also emailed or pushed to their phone. A notification is written in the same transaction as
 * the change that causes it, and the same event never notifies the same person twice (dedupe key).
 * Email goes through the mail outbox; push is sent after the change commits, and retried by the frequent job.
 */

export const NOTIFICATION_KINDS = [
  "lead_assigned",
  "message_received",
  "task_due",
  "approval_waiting",
  "approval_decided",
  "payment_overdue",
  "id_expiring",
  "permit_expiring",
] as const satisfies readonly NotificationKind[];

/** Defaults when a person has not changed a kind: urgent things push, slow things email. */
export const DEFAULT_CHANNELS: Record<NotificationKind, { email: boolean; push: boolean }> = {
  lead_assigned: { email: false, push: true },
  message_received: { email: false, push: true },
  task_due: { email: false, push: true },
  approval_waiting: { email: true, push: true },
  approval_decided: { email: false, push: true },
  payment_overdue: { email: true, push: false },
  id_expiring: { email: true, push: false },
  permit_expiring: { email: true, push: false },
};

export type NotificationParams = Record<string, string | number | null | undefined>;

export type NewNotification = {
  userId: string;
  kind: NotificationKind;
  params: NotificationParams;
  /** App path without locale, e.g. "/leads/<id>". */
  link: string | null;
  dedupeKey: string;
};

/** The title and body of a notification in one language. */
export function renderNotification(kind: NotificationKind, params: NotificationParams, locale: Locale): { title: string; body: string } {
  const m = getMessages(locale).notify;
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) p[k] = v === null || v === undefined ? "" : String(v);
  if (params.date) p.date = formatDay(String(params.date), locale);
  if (params.amount !== undefined && params.amount !== null) p.amount = formatAed(String(params.amount), locale);
  if (params.time) {
    p.time = new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-AE", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Dubai",
    }).format(new Date(String(params.time)));
  }
  switch (kind) {
    case "approval_decided":
      return {
        title: fmt(params.decision === "approved" ? m.approval_decided.titleApproved : m.approval_decided.titleRejected, p),
        body: p.note ? fmt(m.approval_decided.bodyNote, p) : m.approval_decided.body,
      };
    case "id_expiring":
      return {
        title: fmt(m.id_expiring.title, p),
        body: fmt(m.id_expiring.body, { ...p, docType: getMessages(locale).enums.idDocType[p.docType as keyof Messages["enums"]["idDocType"]] ?? p.docType }),
      };
    case "permit_expiring":
      return {
        title: fmt(m.permit_expiring.title, p),
        body: fmt(p.which === "form_a" ? m.permit_expiring.bodyFormA : m.permit_expiring.bodyPermit, p),
      };
    case "lead_assigned":
      p.source = getMessages(locale).enums.leadSource[p.source as keyof Messages["enums"]["leadSource"]] ?? p.source;
      return {
        title: fmt(m.lead_assigned.title, p),
        body: p.enquiry ? fmt(m.lead_assigned.bodyEnquiry, p) : fmt(m.lead_assigned.body, p),
      };
    default:
      return { title: fmt(m[kind].title, p), body: fmt(m[kind].body, p) };
  }
}

type Messages = ReturnType<typeof getMessages>;

function appUrl(locale: Locale, link: string | null): string {
  const base = (process.env.PUBLIC_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}/${locale}${link ?? "/notifications"}`;
}

/**
 * Records notifications inside the caller's transaction. Inactive users and repeats (same dedupe key) are
 * skipped. Returns how many were new.
 */
export async function notify(trx: Trx, items: NewNotification[]): Promise<number> {
  if (items.length === 0) return 0;
  const userIds = [...new Set(items.map((n) => n.userId))];
  const [users, settings] = await Promise.all([
    trx.selectFrom("users").select(["id", "email", "locale", "isActive"]).where("id", "in", userIds).execute(),
    trx.selectFrom("notificationSettings").selectAll().where("userId", "in", userIds).execute(),
  ]);
  let created = 0;
  for (const n of items) {
    const user = users.find((u) => u.id === n.userId);
    if (!user?.isActive) continue;
    const channels = settings.find((s) => s.userId === n.userId && s.kind === n.kind) ?? DEFAULT_CHANNELS[n.kind];
    const row = await trx
      .insertInto("notifications")
      .values({
        userId: n.userId,
        kind: n.kind,
        params: JSON.stringify(n.params),
        link: n.link,
        dedupeKey: n.dedupeKey,
        pushPending: channels.push,
      })
      .onConflict((oc) => oc.columns(["userId", "dedupeKey"]).doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!row) continue;
    created++;
    if (channels.email) {
      const locale = user.locale as Locale;
      const { title, body } = renderNotification(n.kind, n.params, locale);
      const m = getMessages(locale).notify;
      await enqueueMail(trx, {
        to: user.email,
        subject: title,
        text: `${body}\n\n${appUrl(locale, n.link)}\n\n${fmt(m.emailFooter, { settings: appUrl(locale, "/notifications/settings") })}`,
        purpose: `notify_${n.kind}`,
      });
    }
  }
  return created;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function listNotifications(userId: string, limit = 100) {
  const rows = await getDb()
    .selectFrom("notifications")
    .select(["id", "kind", "params", "link", "createdAt", "readAt"])
    .where("userId", "=", userId)
    .orderBy("createdAt", "desc")
    .limit(limit)
    .execute();
  return rows.map((r) => ({ ...r, params: (r.params ?? {}) as unknown as NotificationParams }));
}

export async function unreadCount(userId: string): Promise<number> {
  const r = await getDb()
    .selectFrom("notifications")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("userId", "=", userId)
    .where("readAt", "is", null)
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

/** Marks one notification (or, with null, all of them) as read. Only the owner's own rows change. */
export async function markRead(userId: string, notificationId: string | null) {
  let q = getDb().updateTable("notifications").set({ readAt: sql`now()` }).where("userId", "=", userId).where("readAt", "is", null);
  if (notificationId) q = q.where("id", "=", notificationId);
  await q.execute();
}

/** Marks read and returns the link to open, or null when the notification is not this person's. */
export async function openNotification(userId: string, notificationId: string): Promise<string | null> {
  const row = await getDb()
    .updateTable("notifications")
    .set({ readAt: sql`coalesce(read_at, now())` })
    .where("id", "=", notificationId)
    .where("userId", "=", userId)
    .returning("link")
    .executeTakeFirst();
  if (!row) return null;
  return row.link ?? "/notifications";
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function notificationSettings(userId: string) {
  const [rows, user, devices] = await Promise.all([
    getDb().selectFrom("notificationSettings").selectAll().where("userId", "=", userId).execute(),
    getDb().selectFrom("users").select("locale").where("id", "=", userId).executeTakeFirstOrThrow(),
    getDb().selectFrom("pushSubscriptions").select((eb) => eb.fn.countAll<string>().as("n")).where("userId", "=", userId).executeTakeFirstOrThrow(),
  ]);
  return {
    locale: user.locale as Locale,
    devices: Number(devices.n),
    kinds: NOTIFICATION_KINDS.map((kind) => {
      const row = rows.find((r) => r.kind === kind);
      return { kind, email: row?.email ?? DEFAULT_CHANNELS[kind].email, push: row?.push ?? DEFAULT_CHANNELS[kind].push };
    }),
  };
}

export async function saveNotificationSettings(
  userId: string,
  input: { locale: Locale; kinds: { kind: NotificationKind; email: boolean; push: boolean }[] },
) {
  await getDb()
    .transaction()
    .execute(async (trx) => {
      await trx.updateTable("users").set({ locale: input.locale }).where("id", "=", userId).execute();
      for (const k of input.kinds) {
        await trx
          .insertInto("notificationSettings")
          .values({ userId, kind: k.kind, email: k.email, push: k.push })
          .onConflict((oc) => oc.columns(["userId", "kind"]).doUpdateSet({ email: k.email, push: k.push }))
          .execute();
      }
    });
}

// ---------------------------------------------------------------------------
// Push (Web Push with VAPID keys)
// ---------------------------------------------------------------------------

/** The key browsers subscribe with (from the environment, or the server's own: see lib/push-keys). */
export async function vapidPublicKey(): Promise<string | null> {
  return (await vapidKeys().catch(() => null))?.publicKey ?? null;
}

export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

export async function savePushSubscription(userId: string, sub: PushSubscriptionInput, userAgent: string | null) {
  // The same browser can only belong to one person: a shared phone that signs in as someone else moves over.
  await getDb()
    .insertInto("pushSubscriptions")
    .values({ userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null })
    .onConflict((oc) =>
      oc.column("endpoint").doUpdateSet({ userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null }),
    )
    .execute();
}

export async function removePushSubscription(userId: string, endpoint: string) {
  await getDb().deleteFrom("pushSubscriptions").where("userId", "=", userId).where("endpoint", "=", endpoint).execute();
}

const MAX_PUSH_ATTEMPTS = 3;
/** Pushes older than this are dropped rather than sent late (a task reminder an hour late is noise). */
const PUSH_MAX_AGE_MINUTES = 60;

/** Sends pending push messages. Safe to run from several places at once (rows are claimed with SKIP LOCKED). */
export async function deliverPendingPush(limit = 50): Promise<{ sent: number; failed: number; skipped: number }> {
  const result = { sent: 0, failed: 0, skipped: 0 };
  const keys = await vapidKeys().catch(() => null);
  if (!keys) return result;
  const options = {
    vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
    TTL: 60 * 60,
  };
  for (let i = 0; i < limit; i++) {
    const done = await getDb()
      .transaction()
      .execute(async (trx) => {
        const n = await trx
          .selectFrom("notifications")
          .innerJoin("users", "users.id", "notifications.userId")
          .select(["notifications.id", "notifications.userId", "notifications.kind", "notifications.params", "notifications.link", "notifications.createdAt", "notifications.pushAttempts", "users.locale"])
          .where("notifications.pushPending", "=", true)
          .orderBy("notifications.createdAt")
          .limit(1)
          .forUpdate("notifications")
          .skipLocked()
          .executeTakeFirst();
        if (!n) return null;
        const stale = Date.now() - new Date(n.createdAt).getTime() > PUSH_MAX_AGE_MINUTES * 60_000;
        const devices = stale ? [] : await trx.selectFrom("pushSubscriptions").selectAll().where("userId", "=", n.userId).execute();
        if (devices.length === 0) {
          await trx.updateTable("notifications").set({ pushPending: false }).where("id", "=", n.id).execute();
          return "skipped" as const;
        }
        const locale = n.locale as Locale;
        const { title, body } = renderNotification(n.kind, (n.params ?? {}) as unknown as NotificationParams, locale);
        // Opening goes through /notifications/<id> so the notification is marked read.
        const payload = JSON.stringify({ title, body, url: `/${locale}/notifications/${n.id}`, tag: n.id });
        let delivered = 0;
        let retry = false;
        for (const d of devices) {
          try {
            await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, options);
            delivered++;
            await trx.updateTable("pushSubscriptions").set({ lastSuccessAt: sql`now()` }).where("id", "=", d.id).execute();
          } catch (err) {
            const status = (err as { statusCode?: number }).statusCode;
            // 404/410: the browser dropped the subscription (app removed, permission revoked).
            if (status === 404 || status === 410) await trx.deleteFrom("pushSubscriptions").where("id", "=", d.id).execute();
            else retry = true;
          }
        }
        const attempts = n.pushAttempts + 1;
        const finished = delivered > 0 || !retry || attempts >= MAX_PUSH_ATTEMPTS;
        await trx
          .updateTable("notifications")
          .set({ pushAttempts: attempts, pushPending: !finished, pushedAt: delivered > 0 ? sql`now()` : null })
          .where("id", "=", n.id)
          .execute();
        return delivered > 0 ? ("sent" as const) : finished ? ("failed" as const) : ("retry" as const);
      });
    if (!done) break;
    if (done === "sent") result.sent++;
    else if (done === "skipped") result.skipped++;
    else if (done === "failed") result.failed++;
    else break; // A push service is having trouble: leave the rest for the next run.
  }
  return result;
}
