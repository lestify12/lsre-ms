import { listMessages, MailAuthError, MailUnavailableError } from "@/lib/webmail/mailbox";
import { getMailSession } from "@/lib/webmail/session";

/** One page of a folder's emails (and all folders with their unread counts), for the mail app's list pane. */
export async function GET(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const url = new URL(request.url);
  const folder = (url.searchParams.get("f") || "INBOX").slice(0, 500);
  const query = (url.searchParams.get("q") ?? "").slice(0, 200);
  const page = Math.max(1, Number(url.searchParams.get("p")) || 1);
  try {
    const data = await listMessages(session, folder, { page, query });
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof MailAuthError) return Response.json({ error: "expired" }, { status: 401 });
    if (err instanceof MailUnavailableError) return Response.json({ error: "unavailable" }, { status: 503 });
    throw err;
  }
}
