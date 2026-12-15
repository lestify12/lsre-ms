import { getMailSession } from "@/lib/webmail/session";
import { suggestAddresses } from "@/lib/webmail/settings";

/** Addresses for the To / Cc / Bcc boxes: people written to before, colleagues and CRM contacts. */
export async function GET(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 1) return Response.json({ items: [] });
  const items = await suggestAddresses(session.email, q).catch(() => []);
  return Response.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}
