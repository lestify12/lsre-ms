"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { signIn, signOut } from "@/auth";
import { isLocale } from "@/i18n/config";
import { sendPendingMail } from "@/lib/mail";
import { normalizeCode, normalizeEmail, requestStaffCode } from "@/lib/services/staff-login";

function safeLocale(value: FormDataEntryValue | null) {
  const v = String(value ?? "");
  return isLocale(v) ? v : "en";
}

export async function signOutAction(formData: FormData) {
  await signOut({ redirectTo: `/${safeLocale(formData.get("locale"))}/login` });
}

export async function signInWithProvider(formData: FormData) {
  const provider = String(formData.get("provider"));
  if (provider !== "microsoft-entra-id" && provider !== "google") throw new Error("Unknown provider");
  await signIn(provider, { redirectTo: `/${safeLocale(formData.get("locale"))}` });
}

export async function devSignIn(formData: FormData) {
  await signIn("dev", {
    email: String(formData.get("email") ?? ""),
    redirectTo: `/${safeLocale(formData.get("locale"))}`,
  });
}

function codeStepUrl(locale: string, email: string, extra = "") {
  return `/${locale}/login?step=code&email=${encodeURIComponent(email)}${extra}`;
}

/** Step 1 of signing in by email: always moves on to the code step, whether or not the address is a user. */
export async function requestEmailCode(formData: FormData) {
  const locale = safeLocale(formData.get("locale"));
  const email = normalizeEmail(String(formData.get("email") ?? "")).slice(0, 200);
  if (!email.includes("@")) redirect(`/${locale}/login?error=email`);
  await requestStaffCode(email, locale);
  // Send after answering, so the page moves on at once even if the mail server is slow; the 5-minute job retries.
  after(() => sendPendingMail(3).then(() => undefined));
  redirect(codeStepUrl(locale, email, formData.get("resend") ? "&resent=1" : ""));
}

/** Step 2: checks the code and signs in, or returns to the code step with a message. */
export async function emailCodeSignIn(formData: FormData) {
  const locale = safeLocale(formData.get("locale"));
  const email = normalizeEmail(String(formData.get("email") ?? "")).slice(0, 200);
  try {
    await signIn("email-code", {
      email,
      code: normalizeCode(String(formData.get("code") ?? "")),
      remember: formData.get("remember") === "1" ? "1" : "",
      redirectTo: `/${locale}`,
    });
  } catch (err) {
    if (err instanceof AuthError) redirect(codeStepUrl(locale, email, "&error=code"));
    throw err;
  }
}
