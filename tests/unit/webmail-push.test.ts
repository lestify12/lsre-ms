import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { openSecret, sealSecret, vapidKeys } from "@/lib/push-keys";
import { alertFor, refreshPushPassword, validPushKeys } from "@/lib/webmail/push";
import type { MessageSummary } from "@/lib/webmail/mailbox";

function msg(uid: number, name: string, subject: string): MessageSummary {
  return {
    uid,
    subject,
    from: { name, address: `${name.toLowerCase()}@example.com` },
    to: [],
    date: null,
    seen: false,
    flagged: false,
    answered: false,
    hasAttachments: false,
    size: 100,
    preview: "Hello there",
  };
}

describe("phone alerts for new email", () => {
  afterAll(async () => {
    await getDb().deleteFrom("webmailPush").where("email", "=", "push-test@lsre.test").execute();
  });

  it("seals secrets so only the same purpose opens them", () => {
    const sealed = sealSecret("p@ss", "webmail-push-v1");
    expect(sealed).not.toContain("p@ss");
    expect(openSecret(sealed, "webmail-push-v1")).toBe("p@ss");
    expect(openSecret(sealed, "app-keys-v1")).toBeNull();
    expect(openSecret("garbage", "webmail-push-v1")).toBeNull();
  });

  it("makes the server's push keys once and keeps them", async () => {
    const a = await vapidKeys();
    const b = await vapidKeys();
    expect(a?.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(b?.publicKey).toBe(a?.publicKey);
    const row = await getDb().selectFrom("appKeys").select("value").where("name", "=", "vapid").executeTakeFirstOrThrow();
    expect(row.value).not.toContain(a!.privateKey);
  });

  it("checks a device's subscription", () => {
    expect(validPushKeys({ endpoint: "https://push.example.com/abc123", keys: { p256dh: "k", auth: "a" } })).toEqual({
      endpoint: "https://push.example.com/abc123",
      p256dh: "k",
      auth: "a",
    });
    expect(validPushKeys({ endpoint: "http://insecure.example.com/abc123", keys: { p256dh: "k", auth: "a" } })).toBeNull();
    expect(validPushKeys({ endpoint: "https://push.example.com/abc123", keys: {} })).toBeNull();
    expect(validPushKeys(null)).toBeNull();
  });

  it("sends one alert per email, or a summary for many", () => {
    const few = alertFor([msg(5, "Sara", "Viewing"), msg(6, "Omar", "Offer")], "", 7);
    expect(few).toHaveLength(2);
    expect(few[0]).toMatchObject({ title: "Sara", url: "/INBOX/5", tag: "mail-5", badge: 7, icon: "/icons/mail-192.png" });
    expect(few[0].body).toBe("Viewing\nHello there");
    const many = alertFor([1, 2, 3, 4, 5].map((u) => msg(u, u % 2 ? "Sara" : "Omar", "Hi")), "/webmail", 12);
    expect(many).toHaveLength(1);
    expect(many[0]).toMatchObject({ title: "5 new emails", body: "From Sara, Omar", url: "/webmail/INBOX" });
  });

  it("starts alerts again with the new password after signing in", async () => {
    const db = getDb();
    await db
      .insertInto("webmailPush")
      .values({ email: "push-test@lsre.test", endpoint: "https://push.example.com/t1", p256dh: "k", auth: "a", secret: "old", stopped: "password" })
      .execute();
    await refreshPushPassword("push-test@lsre.test", "new-pass");
    const row = await db.selectFrom("webmailPush").select(["secret", "stopped"]).where("endpoint", "=", "https://push.example.com/t1").executeTakeFirstOrThrow();
    expect(row.stopped).toBeNull();
    expect(openSecret(row.secret, "webmail-push-v1")).toBe("new-pass");
  });
});
