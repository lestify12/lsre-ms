import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getLocale } from "@/i18n/server";
import { clientForSession, endClientSession, type PortalClient } from "@/lib/services/client-portal";

/** Portal sessions use their own cookie, separate from staff sign-in. */
export const CLIENT_COOKIE = "lsre_client";

export const getCurrentClient = cache(async (): Promise<PortalClient | null> => {
  await io();
  const token = (await cookies()).get(CLIENT_COOKIE)?.value;
  if (!token) return null;
  return clientForSession(token);
});

export async function requireClient(): Promise<PortalClient> {
  const client = await getCurrentClient();
  if (!client) redirect(`/${await getLocale()}/portal/login`);
  return client;
}

export async function setClientCookie(token: string, expiresAt: Date) {
  (await cookies()).set(CLIENT_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearClientSession() {
  const jar = await cookies();
  const token = jar.get(CLIENT_COOKIE)?.value;
  if (token) await endClientSession(token);
  jar.delete(CLIENT_COOKIE);
}
