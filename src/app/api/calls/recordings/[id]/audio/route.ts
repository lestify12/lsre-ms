import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { recordingForPlayback } from "@/lib/services/calls";
import { fileResponse, rangeResponse } from "@/lib/storage";

/** Plays a call recording (?stream=1 serves it in ranges from this site instead of redirecting to storage) in the CRM, for the agent on the call, their sales manager, management and admins. */
export async function GET(request: Request, ctx: RouteContext<"/api/calls/recordings/[id]/audio">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const file = await recordingForPlayback(user, id);
    // ?stream=1: from this site's own address, so the player's Louder switch can work on the sound.
    if (new URL(request.url).searchParams.has("stream")) return await rangeResponse(file, request.headers.get("range"));
    return await fileResponse({ key: file.key, encrypted: false, mimeType: file.mimeType, cacheControl: "private, no-store" });
  } catch (e) {
    if (e instanceof DomainError) return NextResponse.json({ error: e.code }, { status: e.code === "forbidden" ? 403 : 404 });
    throw e;
  }
}
