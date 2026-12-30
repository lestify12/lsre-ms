import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { appOrigin, requestOrigin } from "@/lib/hris/request";
import { issueSsoToken } from "@/lib/services/hris";

/**
 * "Open HRIS" from the CRM: a signed-in CRM user gets a one-time pass and goes on to the HRIS address, which signs
 * them in with it (src/app/hris/sso). Anyone not signed in goes to the CRM sign-in first.
 */
export async function GET() {
  const here = await requestOrigin();
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(`${here}/en/login`, { status: 303, headers: { "Cache-Control": "no-store" } });
  const hris = await appOrigin("hris");
  if (!hris) return new NextResponse("The HRIS address isn't set up for this site (set HRIS_URL).", { status: 404 });
  const token = await issueSsoToken(user.id);
  return NextResponse.redirect(`${hris}/sso?t=${encodeURIComponent(token)}`, { status: 303, headers: { "Cache-Control": "no-store" } });
}
