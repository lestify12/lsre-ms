import { vapidKeys } from "@/lib/push-keys";
import { MailAuthError, MailUnavailableError } from "@/lib/webmail/mailbox";
import { pushStatus, subscribeMailPush, unsubscribeMailPush, validPushKeys } from "@/lib/webmail/push";
import { getMailSession, mailBase } from "@/lib/webmail/session";

const noStore = { "Cache-Control": "private, no-store" };

/** Alerts while the app is closed, for this device: GET ?endpoint= (status and the key to subscribe with), POST (on), DELETE (off). */
export async function GET(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const keys = await vapidKeys().catch(() => null);
  const endpoint = new URL(request.url).searchParams.get("endpoint") ?? "";
  const status = endpoint ? await pushStatus(session.email, endpoint) : { on: false, stopped: null };
  return Response.json({ publicKey: keys?.publicKey ?? null, ...status }, { headers: noStore });
}

export async function POST(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const keys = validPushKeys(await request.json().catch(() => null));
  if (!keys) return Response.json({ error: "invalid" }, { status: 400 });
  try {
    await subscribeMailPush(session, keys, await mailBase());
  } catch (err) {
    if (err instanceof MailAuthError) return Response.json({ error: "expired" }, { status: 401 });
    if (err instanceof MailUnavailableError) return Response.json({ error: "unavailable" }, { status: 503 });
    throw err;
  }
  return Response.json({ ok: true }, { headers: noStore });
}

export async function DELETE(request: Request) {
  const session = await getMailSession();
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  if (session && endpoint) await unsubscribeMailPush(session.email, endpoint);
  return Response.json({ ok: true }, { headers: noStore });
}
