import type { UserRole } from "../db-types";

/** The signed-in user, as seen by permission checks and services. */
export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  teamId: string | null;
  brn: string | null;
  brnExpiry: string | null;
};

const ALL: readonly UserRole[] = [
  "admin",
  "management",
  "sales_manager",
  "agent",
  "listing_coordinator",
  "finance",
  "compliance",
];

const rules = {
  manageUsers: ["admin"],
  manageSettings: ["admin"],
  viewAuditLog: ["admin", "management", "compliance"],
  reviewKyc: ["admin", "compliance"],
  requestKyc: ["admin", "management", "sales_manager", "agent", "compliance"],
  manageContacts: ["admin", "management", "sales_manager", "agent", "compliance"],
  manageLeads: ["admin", "management", "sales_manager", "agent"],
  assignLeads: ["admin", "management", "sales_manager"],
  manageListings: ["admin", "management", "sales_manager", "agent", "listing_coordinator"],
  manageAnyListing: ["admin", "management", "sales_manager", "listing_coordinator"],
  manageProjects: ["admin", "management", "sales_manager", "listing_coordinator"],
  viewProjects: ALL,
  manageDeals: ["admin", "management", "sales_manager", "agent"],
  manageCommissions: ["admin", "management", "finance"],
  approveSplits: ["admin", "management"],
  recordPayments: ["admin", "management", "sales_manager", "agent", "finance"],
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof rules;

export function can(user: Pick<CurrentUser, "role">, permission: Permission): boolean {
  return (rules[permission] as readonly UserRole[]).includes(user.role);
}

/**
 * Which records a user sees for contacts, leads and deals.
 * - all: every record
 * - team: records owned by anyone in their team
 * - own: only records they own (agents)
 *
 * Agents see only their own clients so the client database stays protected when someone leaves.
 * Listings, projects and units are company inventory and visible to everyone.
 */
export type RecordScope = "all" | "team" | "own";

export function recordScope(user: Pick<CurrentUser, "role">): RecordScope {
  switch (user.role) {
    case "agent":
      return "own";
    case "sales_manager":
      return "team";
    default:
      return "all";
  }
}

/** True if the user may see a record owned by `ownerId` (whose team is `ownerTeamId`). */
export function canSeeOwnedRecord(
  user: Pick<CurrentUser, "id" | "role" | "teamId">,
  ownerId: string | null,
  ownerTeamId: string | null,
): boolean {
  const scope = recordScope(user);
  if (scope === "all") return true;
  if (ownerId === user.id) return true;
  if (scope === "team") return user.teamId !== null && ownerTeamId === user.teamId;
  return false;
}

/** True if the agent's broker registration (BRN) is missing or expired on `onDate` (YYYY-MM-DD). */
export function brnExpired(user: Pick<CurrentUser, "brn" | "brnExpiry">, onDate: string): boolean {
  if (!user.brn) return true;
  return user.brnExpiry !== null && user.brnExpiry < onDate;
}
