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
  "marketing_manager",
  "marketing_agent",
];

const rules = {
  manageUsers: ["admin"],
  manageSettings: ["admin"],
  viewAuditLog: ["admin", "management", "compliance"],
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
  approveExports: ["admin", "management"],
  managePayouts: ["admin", "finance"],
  requestExport: ["admin", "management", "sales_manager", "compliance"],
  viewReports: ["admin", "management", "sales_manager", "finance", "compliance"],
  importLeads: ["admin", "management", "sales_manager"],
  manageClientPortal: ["admin", "management", "sales_manager", "agent"],
  viewAnalytics: ["admin", "management", "sales_manager"],
  publishListings: ["admin", "management", "listing_coordinator"],
  // Marketing Center. Director = management, sales agent = agent.
  viewMarketing: ["admin", "management", "sales_manager", "agent", "marketing_manager", "marketing_agent"],
  manageMarketingContent: ["admin", "marketing_manager", "marketing_agent"],
  manageAllMarketingContent: ["admin", "marketing_manager"],
  // Marketing managers approve posts only while Marketing settings allow it (see canApproveMarketing).
  approveMarketingPosts: ["admin", "management", "marketing_manager"],
  approveMarketingCampaigns: ["admin", "management"],
  assignSocial: ["admin", "management", "sales_manager", "marketing_manager"],
  viewMarketingAnalytics: ["admin", "management", "marketing_manager"],
  manageMarketingSettings: ["admin"],
  simulateSocialEvents: ["admin", "marketing_manager", "marketing_agent"],
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof rules;

/** Management and admin make these changes directly; everyone else asks for approval. */
export function decidesDirectly(user: Pick<CurrentUser, "role">): boolean {
  return user.role === "admin" || user.role === "management";
}

/**
 * While true, only admins see and open the Marketing Center (the company isn't using it yet).
 * Set to false to give it back to the roles listed under the marketing permissions.
 */
export const MARKETING_ADMIN_ONLY = true;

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

/**
 * Which social conversations and marketing leads a user can reach.
 * - all: everything
 * - team_unassigned: assigned to someone in their team, or not assigned yet (sales managers)
 * - own_unassigned: assigned to them, or not assigned yet so they can pick it up (marketing agents)
 * - own: only assigned to them (sales agents)
 */
export type SocialScope = "all" | "team_unassigned" | "own_unassigned" | "own" | "none";

export function socialScope(user: Pick<CurrentUser, "role">): SocialScope {
  switch (user.role) {
    case "admin":
    case "management":
    case "marketing_manager":
      return "all";
    case "sales_manager":
      return "team_unassigned";
    case "marketing_agent":
      return "own_unassigned";
    case "agent":
      return "own";
    default:
      return "none";
  }
}

/** True if the user may open and work a social conversation or marketing lead assigned to `assigneeId` (team `assigneeTeamId`). */
export function canReachSocialRecord(
  user: Pick<CurrentUser, "id" | "role" | "teamId">,
  assigneeId: string | null,
  assigneeTeamId: string | null,
): boolean {
  const scope = socialScope(user);
  if (scope === "all") return true;
  if (scope === "none") return false;
  if (assigneeId === user.id) return true;
  if (scope === "own") return false;
  if (assigneeId === null) return true;
  return scope === "team_unassigned" && user.teamId !== null && assigneeTeamId === user.teamId;
}
