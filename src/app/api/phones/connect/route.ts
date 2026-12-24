import { NextResponse, type NextRequest } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { enterpriseSignupUrl, PhoneApiError } from "@/lib/services/phones";
import { appBaseUrl } from "@/lib/tokens";

/** "Sign up with Google": sends the admin to Google to create the company's Android Enterprise. */
export async function GET(request: NextRequest) {
  const base = await appBaseUrl();
  const locale = request.nextUrl.searchParams.get("locale") === "ar" ? "ar" : "en";
  const back = `${base}/${locale}/admin/phones`;
  const user = await getCurrentUser();
  if (!user || !can(user, "manageSettings")) return NextResponse.redirect(`${back}?error=forbidden`);
  try {
    const url = await enterpriseSignupUrl(user, `${base}/api/phones/signup?locale=${locale}`);
    return NextResponse.redirect(url);
  } catch (err) {
    const detail = err instanceof PhoneApiError ? `&detail=${encodeURIComponent(err.message.slice(0, 200))}` : "";
    return NextResponse.redirect(`${back}?error=google${detail}`);
  }
}
