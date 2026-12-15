import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { readListingPhoto, readListingPhotoInternal } from "@/lib/services/portals";
import { fileResponse } from "@/lib/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Listing photos. Public while the listing is active (portals fetch them); otherwise only for signed-in users. */
export async function GET(_request: Request, ctx: RouteContext<"/api/media/[id]">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const publicPhoto = await readListingPhoto(id);
  const photo = publicPhoto ?? ((await getCurrentUser()) ? await readListingPhotoInternal(id) : null);
  if (!photo) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return fileResponse({
    key: photo.storageKey,
    encrypted: false,
    mimeType: photo.mimeType,
    cacheControl: publicPhoto ? "public, max-age=3600" : "private, max-age=300",
  });
}
