import "server-only";
import { getDb } from "../db";
import { recordScope, type CurrentUser } from "../auth/permissions";

/** Active users who can own clients and deals (agents and sales managers), limited to the caller's team for sales managers. */
export async function listAssignableUsers(user: CurrentUser) {
  return getDb()
    .selectFrom("users")
    .leftJoin("teams", "teams.id", "users.teamId")
    .select(["users.id", "users.fullName", "users.role", "users.teamId", "teams.name as teamName"])
    .where("users.isActive", "=", true)
    .where("users.role", "in", ["agent", "sales_manager"])
    .$if(recordScope(user, "write") === "team", (qb) => qb.where("users.teamId", "=", user.teamId))
    .orderBy("teams.name")
    .orderBy("users.fullName")
    .execute();
}

export async function listTeams() {
  return getDb().selectFrom("teams").select(["id", "name"]).orderBy("name").execute();
}
