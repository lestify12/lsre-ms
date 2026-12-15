import { getDb } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/permissions";

export async function userByEmail(email: string): Promise<CurrentUser> {
  return getDb()
    .selectFrom("users")
    .select(["id", "email", "fullName", "role", "teamId", "brn", "brnExpiry"])
    .where("email", "=", email)
    .executeTakeFirstOrThrow();
}

export async function contactByName(fullName: string) {
  return getDb().selectFrom("contacts").select(["id", "ownerUserId"]).where("fullName", "=", fullName).executeTakeFirstOrThrow();
}

export async function errorCode(promise: Promise<unknown>): Promise<string | null> {
  const { toErrorCode } = await import("@/lib/errors");
  try {
    await promise;
    return null;
  } catch (err) {
    return toErrorCode(err)?.code ?? `unmapped: ${String(err)}`;
  }
}
