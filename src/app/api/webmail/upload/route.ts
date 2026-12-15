import { getMailSession } from "@/lib/webmail/session";
import { MAIL_ATTACHMENT_LIMIT, prepareMailUpload, storeMailUpload } from "@/lib/webmail/uploads";

/**
 * Attachments for an email being written.
 * POST {name, type, size} → where to upload it ({url, headers, token}), or {direct:false} with local storage.
 * PUT (the file itself, name in ?name=) → {token}; only used with local storage.
 */
export async function POST(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { name?: unknown; type?: unknown; size?: unknown } | null;
  const size = Number(body?.size);
  if (!body || !Number.isFinite(size) || size <= 0) return Response.json({ error: "bad_request" }, { status: 400 });
  if (size > MAIL_ATTACHMENT_LIMIT) return Response.json({ error: "too_large" }, { status: 413 });
  const target = await prepareMailUpload(session.email, { name: String(body.name ?? "file"), type: String(body.type ?? ""), size });
  if (!target) return Response.json({ direct: false });
  return Response.json({ direct: true, ...target });
}

export async function PUT(request: Request) {
  const session = await getMailSession();
  if (!session) return Response.json({ error: "expired" }, { status: 401 });
  const url = new URL(request.url);
  const declared = Number(request.headers.get("content-length"));
  if (declared > MAIL_ATTACHMENT_LIMIT) return Response.json({ error: "too_large" }, { status: 413 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.length) return Response.json({ error: "bad_request" }, { status: 400 });
  if (bytes.length > MAIL_ATTACHMENT_LIMIT) return Response.json({ error: "too_large" }, { status: 413 });
  const token = await storeMailUpload(session.email, {
    name: (url.searchParams.get("name") ?? "file").slice(0, 200),
    type: (request.headers.get("content-type") ?? "application/octet-stream").slice(0, 100),
    bytes,
  });
  return Response.json({ token });
}
