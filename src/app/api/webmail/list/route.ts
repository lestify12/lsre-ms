import { LIST_FILTERS, listMessages, MailAuthError, MailUnavailableError, searchAllFolders, type ListFilter } from "@/lib/webmail/mailbox";
import { getMailSession } from "@/lib/webmail/session";

/**
 * One page of a folder's emails (and all folders with their unread counts), for the mail app's list pane.
 * `?f` folder, `q` search words, `p` page, `filter` unread | flagged | files, `all=1` search every folder.
 */
export async function GET(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const url = new URL(request.url);
  const folder = (url.searchParams.get("f") || "INBOX").slice(0, 500);
  const query = (url.searchParams.get("q") ?? "").slice(0, 200);
  const page = Math.max(1, Number(url.searchParams.get("p")) || 1);
  const rawFilter = url.searchParams.get("filter");
  const filter = LIST_FILTERS.includes(rawFilter as ListFilter) ? (rawFilter as ListFilter) : undefined;
  const everywhere = url.searchParams.get("all") === "1" && Boolean(query.trim() || filter);
  try {
    if (everywhere) {
      const found = await searchAllFolders(session, { query, filter });
      const data = { folders: found.folders, folder: found.folders.find((f) => f.path === folder) ?? null, messages: found.messages, total: found.total, page: 1, pages: 1 };
      return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
    }
    const data = await listMessages(session, folder, { page, query, filter });
    return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof MailAuthError) return Response.json({ error: "expired" }, { status: 401 });
    if (err instanceof MailUnavailableError) return Response.json({ error: "unavailable" }, { status: 503 });
    throw err;
  }
}
