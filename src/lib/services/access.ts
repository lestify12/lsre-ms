import "server-only";
import { getDb } from "../db";
import { can, recordScope, type AccessMode, type CurrentUser } from "../auth/permissions";
import { canAccessContact } from "./contacts";

/**
 * Deal access: agents open their team's deals but change only deals they work on;
 * sales managers open and change their team's deals; everyone else all deals.
 */
export async function canAccessDeal(user: CurrentUser, dealId: string, mode: AccessMode = "read"): Promise<boolean> {
  const scope = recordScope(user, mode);
  const deal = await getDb().selectFrom("deals").select(["id", "teamId"]).where("id", "=", dealId).executeTakeFirst();
  if (!deal) return false;
  if (scope === "all") return true;
  if (scope === "team" && user.teamId && deal.teamId === user.teamId) return true;
  const onDeal = await getDb()
    .selectFrom("dealAgents")
    .select("userId")
    .where("dealId", "=", dealId)
    .where("userId", "=", user.id)
    .executeTakeFirst();
  return !!onDeal;
}

/** May `user` read documents and activity attached to this record? */
export function canReadOwner(user: CurrentUser, ownerType: string, ownerId: string): Promise<boolean> {
  return canReachOwner(user, ownerType, ownerId, "read");
}

/** May `user` log activity against this record? Same rule as changing it. */
export function canActOnOwner(user: CurrentUser, ownerType: string, ownerId: string): Promise<boolean> {
  return canReachOwner(user, ownerType, ownerId, "write");
}

async function canReachOwner(user: CurrentUser, ownerType: string, ownerId: string, mode: AccessMode): Promise<boolean> {
  switch (ownerType) {
    case "contact":
      return canAccessContact(user, ownerId, mode);
    case "deal":
      return canAccessDeal(user, ownerId, mode);
    case "user":
      return user.id === ownerId || can(user, "manageUsers");
    case "listing":
    case "property":
    case "project":
    case "developer":
    case "company":
      return true;
    default:
      return false;
  }
}

/** May `user` attach documents to this record? */
export async function canWriteOwner(user: CurrentUser, ownerType: string, ownerId: string): Promise<boolean> {
  switch (ownerType) {
    case "contact":
      return can(user, "manageContacts") && (await canAccessContact(user, ownerId, "write"));
    case "deal":
      return (can(user, "manageDeals") || can(user, "recordPayments")) && (await canAccessDeal(user, ownerId, "write"));
    case "listing":
    case "property":
      return can(user, "manageListings");
    case "project":
    case "developer":
      return can(user, "manageProjects");
    case "user":
    case "company":
      return can(user, "manageUsers");
    default:
      return false;
  }
}
