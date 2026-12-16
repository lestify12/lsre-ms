import { NextResponse, type NextRequest } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { completeMetaLogin, META_STATE_COOKIE } from "@/lib/services/meta-leads";
import { appBaseUrl } from "@/lib/tokens";

/** Facebook sends the admin back here after they allowed the app; their Pages are then connected. */
export async function GET(request: NextRequest) {
  const base = await appBaseUrl();
  const q = request.nextUrl.searchParams;
  const [state, locale = "en"] = (request.cookies.get(META_STATE_COOKIE)?.value ?? "").split(".");
  const back = `${base}/${locale === "ar" ? "ar" : "en"}/admin/meta`;
  const done = (query: string) => {
    const res = NextResponse.redirect(`${back}?${query}`);
    res.cookies.delete({ name: META_STATE_COOKIE, path: "/api/meta" });
    return res;
  };
  const user = await getCurrentUser();
  if (!user || !can(user, "manageSettings")) return done("error=forbidden");
  if (!state || q.get("state") !== state) return done("error=state");
  const code = q.get("code");
  if (!code) return done(q.get("error") === "access_denied" ? "error=denied" : "error=meta");
  try {
    const { pages } = await completeMetaLogin(user, code, `${base}/api/meta/callback`);
    return done(`connected=${pages}`);
  } catch (err) {
    return done(`error=meta&detail=${encodeURIComponent((err instanceof Error ? err.message : "").slice(0, 200))}`);
  }
}
