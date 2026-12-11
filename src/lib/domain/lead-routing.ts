import type { LeadStatus } from "../db-types";

export type RoutingCandidate = {
  id: string;
  lastLeadAssignedAt: Date | null;
  brn: string | null;
  brnExpiry: string | null;
};

/**
 * Round-robin: the agent with a valid BRN who received a lead longest ago (or never) gets the next one.
 * Returns null when nobody is eligible.
 */
export function pickAgent(candidates: RoutingCandidate[], today: string): string | null {
  const eligible = candidates.filter((c) => c.brn && (!c.brnExpiry || c.brnExpiry >= today));
  eligible.sort((a, b) => {
    const at = a.lastLeadAssignedAt?.getTime() ?? -Infinity;
    const bt = b.lastLeadAssignedAt?.getTime() ?? -Infinity;
    return at - bt || a.id.localeCompare(b.id);
  });
  return eligible[0]?.id ?? null;
}

export const OPEN_LEAD_STATUSES: LeadStatus[] = ["new", "contacted", "qualified", "viewing", "negotiating"];

/**
 * A lead goes back to the team pool when its owner hasn't logged activity for too long:
 * `daysNew` for leads still in "new", `daysActive` for other open leads.
 */
export function isStale(
  lead: { status: LeadStatus; lastActivityAt: Date | null; assignedAt: Date | null; createdAt: Date },
  now: Date,
  daysNew: number,
  daysActive: number,
): boolean {
  if (!OPEN_LEAD_STATUSES.includes(lead.status)) return false;
  const since = lead.lastActivityAt ?? lead.assignedAt ?? lead.createdAt;
  const limit = lead.status === "new" ? daysNew : daysActive;
  return now.getTime() - since.getTime() > limit * 86_400_000;
}
