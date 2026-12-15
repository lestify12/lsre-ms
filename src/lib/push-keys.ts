import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import { getDb } from "./db";

/**
 * The Web Push (VAPID) keys that phone notifications are signed with. VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY from
 * the environment when set; otherwise the server makes a pair once and keeps it in the database, the private
 * key encrypted with a key derived from AUTH_SECRET. So notifications work without setting anything by hand.
 */
export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

const NAME = "vapid";

function key(purpose: string): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return Buffer.from(hkdfSync("sha256", secret, "lsre", purpose, 32));
}

/** Encrypts a secret for storage, under a key derived from AUTH_SECRET for this purpose (AES-256-GCM). */
export function sealSecret(text: string, purpose = "app-keys-v1"): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function openSecret(value: string, purpose = "app-keys-v1"): string | null {
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(purpose), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

let cached: VapidKeys | null = null;

export async function vapidKeys(): Promise<VapidKeys | null> {
  const subject = process.env.VAPID_SUBJECT ?? "mailto:it@example.com";
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY, subject };
  }
  if (cached) return cached;
  if (!process.env.AUTH_SECRET) return null;
  const db = getDb();
  let row = await db.selectFrom("appKeys").select("value").where("name", "=", NAME).executeTakeFirst();
  if (!row) {
    const made = generateVAPIDKeys();
    // Two servers starting at once: the first pair saved wins and both use it.
    await db
      .insertInto("appKeys")
      .values({ name: NAME, value: JSON.stringify({ publicKey: made.publicKey, privateKey: sealSecret(made.privateKey) }) })
      .onConflict((oc) => oc.column("name").doNothing())
      .execute();
    row = await db.selectFrom("appKeys").select("value").where("name", "=", NAME).executeTakeFirstOrThrow();
  }
  const stored = JSON.parse(row.value) as { publicKey: string; privateKey: string };
  const privateKey = openSecret(stored.privateKey);
  if (!privateKey) return null; // AUTH_SECRET changed: the old key can't be read (delete the app_keys row to make a new one).
  cached = { publicKey: stored.publicKey, privateKey, subject };
  return cached;
}
