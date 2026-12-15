"use server";

import { signIn, signOut } from "@/auth";
import { isLocale } from "@/i18n/config";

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
