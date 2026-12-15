import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { readPostImage } from "@/lib/services/marketing/content";
import { fileResponse } from "@/lib/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Images attached to marketing posts. Staff only: they are drafts until published. */
export async function GET(_request: Request, ctx: RouteContext<"/api/marketing-media/[id]">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const image = await readPostImage(user, id).catch(() => null);
  if (!image) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return fileResponse({ key: image.storageKey, encrypted: false, mimeType: image.mimeType, cacheControl: "private, max-age=300" });
}
