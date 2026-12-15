import { getAttachment, MailAuthError, MailUnavailableError } from "@/lib/webmail/mailbox";
import { getMailSession } from "@/lib/webmail/session";

/** An attachment, or a picture sent inside an email (c=cid), for the signed-in mailbox only. */
export async function GET(request: Request) {
  const session = await getMailSession();
  if (!session) return new Response("Sign in again.", { status: 401 });
  const url = new URL(request.url);
  const folder = url.searchParams.get("f") || "INBOX";
  const uid = Number(url.searchParams.get("u"));
  const cid = url.searchParams.get("c");
  const index = Number(url.searchParams.get("i"));
  if (!Number.isInteger(uid) || uid <= 0 || (cid === null && (!Number.isInteger(index) || index < 0))) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const file = await getAttachment(session, folder, uid, cid !== null ? { cid } : { index });
    if (!file) return new Response("Not found", { status: 404 });
    const inlineImage = cid !== null && /^image\/(png|gif|jpe?g|webp)$/i.test(file.contentType);
    const name = file.filename.replace(/[\r\n"\\]/g, "_");
    return new Response(new Uint8Array(file.content), {
      headers: {
        // Only safe picture types are shown in place; everything else downloads, so a file can never run as a page here.
        "Content-Type": inlineImage ? file.contentType : "application/octet-stream",
        "Content-Disposition": `${inlineImage ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        "Content-Length": String(file.content.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    if (err instanceof MailAuthError) return new Response("Sign in again.", { status: 401 });
    if (err instanceof MailUnavailableError) return new Response("The mail server didn't answer.", { status: 503 });
    throw err;
  }
}
