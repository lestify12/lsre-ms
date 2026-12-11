import "server-only";
import { locale as rootLocale } from "next/root-params";
import { isLocale, type Locale } from "./config";
import { getMessages, type Messages } from "./messages";

/** Locale of the current route (from the /[locale] segment). Server Components only. */
export async function getLocale(): Promise<Locale> {
  const value = await rootLocale();
  return isLocale(value) ? value : "en";
}

export async function getI18n(): Promise<{ locale: Locale; m: Messages }> {
  const locale = await getLocale();
  return { locale, m: getMessages(locale) };
}
