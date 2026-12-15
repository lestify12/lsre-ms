import { checkNewMail, MailAuthError, MailUnavailableError } from "@/lib/webmail/mailbox";
import { getMailSession } from "@/lib/webmail/session";

/** Polled while the mail app is open: unread counts, the newest inbox number, and new unread emails since `since`. */
export async function GET(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const since = Math.max(0, Number(new URL(request.url).searchParams.get("since")) || 0);
  try {
    const data = await checkNewMail(session, since);
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof MailAuthError) return Response.json({ error: "expired" }, { status: 401 });
    if (err instanceof MailUnavailableError) return Response.json({ error: "unavailable" }, { status: 503 });
    throw err;
  }
}
