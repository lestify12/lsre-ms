import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { readListingPhoto, readListingPhotoInternal } from "@/lib/services/portals";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Listing photos. Public while the listing is active (portals fetch them); otherwise only for signed-in users. */
export async function GET(_request: Request, ctx: RouteContext<"/api/media/[id]">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const photo = (await readListingPhoto(id)) ?? ((await getCurrentUser()) ? await readListingPhotoInternal(id) : null);
  if (!photo) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return new NextResponse(new Uint8Array(photo.bytes), {
    headers: { "Content-Type": photo.mimeType, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
