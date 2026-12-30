import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/auth";
import { getDb } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { getLocale } from "@/i18n/server";
import { can, type CurrentUser, type Permission } from "./permissions";

/**
 * Loads the signed-in user from the database on every request, so deactivating a user
 * or changing their role takes effect immediately, whatever their session cookie says.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Everything after this point is per-request (session cookies, clock, random values).
  await io();
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const user = await getDb()
    .selectFrom("users")
    .select(["id", "email", "fullName", "role", "teamId", "brn", "brnExpiry"])
    .where("id", "=", id)
    .where("isActive", "=", true)
    .executeTakeFirst();
  return user ?? null;
});

/** For Server Components: the current user, or a redirect to the login page. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/${await getLocale()}/login`);
  // HRIS-only staff have no CRM: send them on to the HRIS, signed in.
  if (user.role === "staff") redirect("/api/hris/sso");
  return user;
}

/** For Server Components: requires a permission; returns null when missing so the page can show "no access". */
export async function requirePermission(permission: Permission): Promise<CurrentUser | null> {
  const user = await requireUser();
  return can(user, permission) ? user : null;
}

/** For Server Actions and Route Handlers: throws instead of redirecting. */
export async function requireActionUser(permission?: Permission): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new DomainError("unauthorized");
  if (permission && !can(user, permission)) throw new DomainError("forbidden");
  return user;
}
