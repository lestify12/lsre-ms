import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { META_STATE_COOKIE, metaLoginUrl } from "@/lib/services/meta-leads";
import { appBaseUrl } from "@/lib/tokens";

/** "Connect with Facebook" on Admin → Meta lead ads: sends the admin to Facebook to choose their Pages. */
export async function GET(request: Request) {
  const base = await appBaseUrl();
  const locale = new URL(request.url).searchParams.get("locale") === "ar" ? "ar" : "en";
  const back = `${base}/${locale}/admin/meta`;
  const user = await getCurrentUser();
  if (!user || !can(user, "manageSettings")) return NextResponse.redirect(`${back}?error=forbidden`);
  const state = randomBytes(18).toString("base64url");
  let url: string;
  try {
    url = await metaLoginUrl(`${base}/api/meta/callback`, state);
  } catch {
    return NextResponse.redirect(`${back}?error=app`);
  }
  const res = NextResponse.redirect(url);
  res.cookies.set(META_STATE_COOKIE, `${state}.${locale}`, { httpOnly: true, secure: base.startsWith("https"), sameSite: "lax", path: "/api/meta", maxAge: 600 });
  return res;
}
