import { DomainError } from "@/lib/errors";
import { getHrViewer } from "@/lib/hris/access";
import { letterFile } from "@/lib/services/hris-assets";
import { fileResponse } from "@/lib/storage";

/** A letter's signature image (`?f=signature`) or the signed paper copy HR uploaded (`?f=upload`). */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getHrViewer();
  if (!viewer) return new Response("Sign in first", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const which = new URL(request.url).searchParams.get("f") === "upload" ? "upload" : "signature";
  try {
    const f = await letterFile(viewer, id, which);
    if (!f) return new Response("Not found", { status: 404 });
    if ("bytes" in f && f.bytes) return new Response(new Uint8Array(f.bytes), { headers: { "Content-Type": f.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    if (!("key" in f) || !f.key) return new Response("Not found", { status: 404 });
    return await fileResponse({ key: f.key, encrypted: false, mimeType: f.mime, cacheControl: "private, no-store" });
  } catch (e) {
    if (e instanceof DomainError) return new Response("Not found", { status: 404 });
    throw e;
  }
}
