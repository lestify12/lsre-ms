import { NextResponse } from "next/server";
import type { Portal } from "@/lib/db-types";
import { feedListings, feedXml, markFeedPulled, PORTALS } from "@/lib/services/portals";
import { matchesSecret, publicBaseUrl } from "@/lib/tokens";

/**
 * XML feed a portal pulls, e.g. /api/feeds/bayut?token=…  (portals fetch a URL; they can't send headers).
 * Disabled until FEED_TOKEN is set.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/feeds/[portal]">) {
  const { portal } = await ctx.params;
  const token = new URL(request.url).searchParams.get("token");
  if (!PORTALS.includes(portal as Portal) || !matchesSecret(token, "FEED_TOKEN")) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const listings = await feedListings(portal as Portal);
  const xml = feedXml(portal as Portal, listings, publicBaseUrl(request));
  await markFeedPulled(portal as Portal, listings.map((l) => l.id));
  return new NextResponse(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
