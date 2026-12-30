"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { signIn, signOut } from "@/auth";
import { requestOrigin } from "@/lib/hris/request";
import { sendPendingMail } from "@/lib/mail";
import { normalizeCode, normalizeEmail, requestStaffCode } from "@/lib/services/staff-login";

/** HRIS sign-in: the same accounts and email codes as the CRM, staying on the HRIS address. */

function codeStepUrl(email: string, extra = "") {
  return `/login?step=code&email=${encodeURIComponent(email)}${extra}`;
}

export async function hrisRequestCode(formData: FormData) {
  const email = normalizeEmail(String(formData.get("email") ?? "")).slice(0, 200);
  if (!email.includes("@")) redirect("/login?error=email");
  await requestStaffCode(email, "en");
  after(() => sendPendingMail(3).then(() => undefined));
  redirect(codeStepUrl(email, formData.get("resend") ? "&resent=1" : ""));
}

export async function hrisCodeSignIn(formData: FormData) {
  const email = normalizeEmail(String(formData.get("email") ?? "")).slice(0, 200);
  try {
    await signIn("email-code", {
      email,
      code: normalizeCode(String(formData.get("code") ?? "")),
      remember: formData.get("remember") === "1" ? "1" : "",
      redirectTo: `${await requestOrigin()}/`,
    });
  } catch (err) {
    if (err instanceof AuthError) redirect(codeStepUrl(email, "&error=code"));
    throw err;
  }
}

export async function hrisDevSignIn(formData: FormData) {
  await signIn("dev", { email: String(formData.get("email") ?? ""), redirectTo: `${await requestOrigin()}/` });
}

export async function hrisSignOut() {
  await signOut({ redirectTo: `${await requestOrigin()}/login` });
}
