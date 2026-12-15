import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { isLocale } from "@/i18n/config";
import { openNotification } from "@/lib/notifications";

/** Opening a notification (from the list or a phone push) marks it read and goes to what it is about. */
export async function GET(request: Request, { params }: RouteContext<"/[locale]/notifications/[id]">) {
  const { locale: raw, id } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL(`/${locale}/login`, request.url));
  const link = /^[0-9a-f-]{36}$/i.test(id) ? await openNotification(user.id, id) : null;
  // Links are app paths we wrote ourselves; anything else falls back to the list.
  const target = link && link.startsWith("/") && !link.startsWith("//") ? link : "/notifications";
  return NextResponse.redirect(new URL(`/${locale}${target}`, request.url));
}
