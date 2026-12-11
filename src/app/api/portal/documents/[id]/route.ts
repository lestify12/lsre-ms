import { NextResponse } from "next/server";
import { getCurrentClient } from "@/lib/auth/client-session";
import { clientDocument } from "@/lib/services/client-portal";
import { getObject } from "@/lib/storage";

/** A document shared with the signed-in portal client. Anything else is a 404. */
export async function GET(_request: Request, ctx: RouteContext<"/api/portal/documents/[id]">) {
  const { id } = await ctx.params;
  const client = await getCurrentClient();
  if (!client || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const doc = await clientDocument(client, id);
  if (!doc) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const bytes = await getObject(doc.storageKey, { encrypted: false });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": doc.mimeType ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
