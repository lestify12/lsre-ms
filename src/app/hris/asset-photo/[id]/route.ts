import { getHrViewer } from "@/lib/hris/access";
import { assetPhoto } from "@/lib/services/hris-assets";
import { fileResponse } from "@/lib/storage";

/** An asset's photo (asset managers, or the person holding it). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getHrViewer();
  if (!viewer) return new Response("Sign in first", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const p = await assetPhoto(viewer, id);
  if (!p) return new Response("Not found", { status: 404 });
  return fileResponse({ key: p.key, encrypted: false, mimeType: p.mime, cacheControl: "private, no-store" });
}
