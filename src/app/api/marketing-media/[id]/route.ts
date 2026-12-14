import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { readPostImage } from "@/lib/services/marketing/content";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Images attached to marketing posts. Staff only: they are drafts until published. */
export async function GET(_request: Request, ctx: RouteContext<"/api/marketing-media/[id]">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const image = await readPostImage(user, id).catch(() => null);
  if (!image) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return new NextResponse(new Uint8Array(image.bytes), {
    headers: { "Content-Type": image.mimeType, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}
