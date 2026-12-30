import { DomainError } from "@/lib/errors";
import { getHrViewer } from "@/lib/hris/access";
import { readDocument } from "@/lib/services/hris-documents";
import { fileResponse } from "@/lib/storage";

/** A staff document: /document/<id> (own, or HR/Directors/IT Head). `?download=1` saves it instead of opening it. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getHrViewer();
  if (!viewer) return new Response("Sign in first", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  try {
    const doc = await readDocument(viewer, id);
    const download = new URL(request.url).searchParams.get("download") === "1";
    return await fileResponse({ key: doc.storageKey, encrypted: doc.encrypted, mimeType: doc.mimeType, fileName: download ? doc.fileName : undefined, cacheControl: "private, no-store" });
  } catch (e) {
    if (e instanceof DomainError) return new Response("Not found", { status: 404 });
    throw e;
  }
}
