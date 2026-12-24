import { NextResponse, type NextRequest } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { completeEnterpriseSignup, PhoneApiError } from "@/lib/services/phones";
import { appBaseUrl } from "@/lib/tokens";

/** Google sends the admin back here after sign-up, with a token that creates the company's Android Enterprise. */
export async function GET(request: NextRequest) {
  const base = await appBaseUrl();
  const q = request.nextUrl.searchParams;
  const back = `${base}/${q.get("locale") === "ar" ? "ar" : "en"}/admin/phones`;
  const user = await getCurrentUser();
  if (!user || !can(user, "manageSettings")) return NextResponse.redirect(`${back}?error=forbidden`);
  const token = q.get("enterpriseToken");
  if (!token) return NextResponse.redirect(`${back}?error=cancelled`);
  try {
    await completeEnterpriseSignup(user, token);
    return NextResponse.redirect(`${back}?connected=1`);
  } catch (err) {
    const detail = err instanceof Error ? `&detail=${encodeURIComponent(err.message.slice(0, 200))}` : "";
    return NextResponse.redirect(`${back}?error=${err instanceof PhoneApiError ? "google" : "setup"}${detail}`);
  }
}
