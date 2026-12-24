import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { projectCover } from "@/lib/services/projects";
import { fileResponse } from "@/lib/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A project's cover photo, for signed-in users. */
export async function GET(_request: Request, ctx: RouteContext<"/api/projects/[id]/cover">) {
  const { id } = await ctx.params;
  if (!UUID.test(id) || !(await getCurrentUser())) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const cover = await projectCover(id);
  if (!cover?.coverKey) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return fileResponse({ key: cover.coverKey, encrypted: false, mimeType: cover.coverMime ?? "image/jpeg", cacheControl: "private, max-age=300" });
}
