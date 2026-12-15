"use client";

import { createContext, use, type ReactNode } from "react";
import type { Locale } from "./config";
import type { Messages } from "./messages";

const I18nContext = createContext<{ locale: Locale; m: Messages } | null>(null);

export function I18nProvider({
  locale,
  messages,
  children,
}: {
  locale: Locale;
  messages: Messages;
  children: ReactNode;
}) {
  return <I18nContext value={{ locale, m: messages }}>{children}</I18nContext>;
}

export function useI18n() {
  const value = use(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
