import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { requestOrigin } from "@/lib/hris/request";

/** Signs in with a one-time pass from the CRM (see /api/hris/sso), then opens the HRIS. */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("t") ?? "";
  const origin = await requestOrigin();
  try {
    await signIn("hris-sso", { token, redirectTo: `${origin}/` });
  } catch (err) {
    if (err instanceof AuthError) redirect("/login?error=sso");
    throw err;
  }
}
