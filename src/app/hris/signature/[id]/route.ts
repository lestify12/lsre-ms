import { DomainError } from "@/lib/errors";
import { getHrViewer } from "@/lib/hris/access";
import { readSignature } from "@/lib/services/hris-documents";

/** A saved signature image: /signature/<employee id> (own, or HR/Directors/IT Head). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getHrViewer();
  if (!viewer) return new Response("Sign in first", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  try {
    const png = await readSignature(viewer, id);
    if (!png) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    if (e instanceof DomainError) return new Response("Not found", { status: 404 });
    throw e;
  }
}
