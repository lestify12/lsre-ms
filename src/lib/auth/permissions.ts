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
  recordPayments: ["admin", "management", "sales_manager", "agent", "finance"],
  // Approvals. Sales managers decide only on their own team's deals; nobody decides on their own request.
  approveDealChanges: ["admin", "management", "sales_manager"],
  approvePayouts: ["admin", "management"],
  approveReassign: ["admin", "management"],
  approveHighRiskKyc: ["admin", "management"],
  approveExports: ["admin", "management"],
  managePayouts: ["admin", "finance"],
  requestExport: ["admin", "management", "sales_manager", "compliance"],
  viewReports: ["admin", "management", "sales_manager", "finance", "compliance"],
  importLeads: ["admin", "management", "sales_manager"],
  manageClientPortal: ["admin", "management", "sales_manager", "agent"],
  viewAnalytics: ["admin", "management", "sales_manager"],
  publishListings: ["admin", "management", "listing_coordinator"],
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof rules;

/** Management and admin make these changes directly; everyone else asks for approval. */
export function decidesDirectly(user: Pick<CurrentUser, "role">): boolean {
  return user.role === "admin" || user.role === "management";
}

export function can(user: Pick<CurrentUser, "role">, permission: Permission): boolean {
  return (rules[permission] as readonly UserRole[]).includes(user.role);
}

/**
 * Which contacts, leads and deals a user can reach.
 * - all: every record
 * - team: records owned by anyone in their team (and their own)
 * - own: only records they own, or deals they work on
 *
 * `read` is what a user can open; `write` is what they can change. Agents read their team's records
 * but change only their own, so teammates can see who is already working a client without
 * being able to edit each other's work. Sales managers read and change their team's records.
 * Listings, projects and units are company inventory and visible to everyone.
 */
export type RecordScope = "all" | "team" | "own";
export type AccessMode = "read" | "write";

export function recordScope(user: Pick<CurrentUser, "role">, mode: AccessMode = "read"): RecordScope {
  switch (user.role) {
    case "agent":
      return mode === "read" ? "team" : "own";
    case "sales_manager":
      return "team";
    default:
      return "all";
  }
}

/** True if the user may open (`read`) or change (`write`) a record owned by `ownerId` (whose team is `ownerTeamId`). */
export function canSeeOwnedRecord(
  user: Pick<CurrentUser, "id" | "role" | "teamId">,
  ownerId: string | null,
  ownerTeamId: string | null,
  mode: AccessMode = "read",
): boolean {
  const scope = recordScope(user, mode);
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
