import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getCurrentUser } from "@/lib/auth/session";
import type { CurrentUser } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { hrCan, type HrPermission, type HrRole } from "./rules";

export type HrViewer = CurrentUser & {
  hrRole: HrRole;
  /** The person's own staff record, if HR has made one. */
  employeeId: string | null;
  firstName: string;
  avatarColor: string;
};

/** The signed-in person as the HRIS sees them, or null. CRM admins always have full access. */
export const getHrViewer = cache(async (): Promise<HrViewer | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const emp = await getDb()
    .selectFrom("hrEmployees")
    .select(["id", "hrRole", "status", "firstName", "avatarColor"])
    .where("userId", "=", user.id)
    .executeTakeFirst();
  const hrRole: HrRole = user.role === "admin" ? "it_head" : emp && emp.status !== "terminated" ? (emp.hrRole as HrRole) : "employee";
  return {
    ...user,
    hrRole,
    employeeId: emp?.id ?? null,
    firstName: emp?.firstName ?? user.fullName.split(/\s+/)[0] ?? user.fullName,
    avatarColor: emp?.avatarColor ?? "#1f3a5f",
  };
});

/** For HRIS pages: the viewer, or off to the HRIS sign-in. */
export async function requireHrViewer(): Promise<HrViewer> {
  const viewer = await getHrViewer();
  if (!viewer) redirect("/login");
  return viewer;
}

/** For HRIS actions: throws instead of redirecting. */
export async function requireHrAction(permission?: HrPermission): Promise<HrViewer> {
  const viewer = await getHrViewer();
  if (!viewer) throw new DomainError("unauthorized");
  if (permission && !hrCan(viewer, permission)) throw new DomainError("forbidden");
  return viewer;
}
