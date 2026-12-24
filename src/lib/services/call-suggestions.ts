import "server-only";
import type { FinanceType, PropertyType } from "../db-types";
import type { CallDetails } from "./call-ai";

/** One thing the client asked for on a call that the lead doesn't say yet; the agent applies it with a click. */
export type CallSuggestion =
  | { kind: "budgetMin"; amount: number }
  | { kind: "budgetMax"; amount: number }
  | { kind: "propertyType"; type: PropertyType }
  | { kind: "bedrooms"; n: number }
  | { kind: "community"; id: string; name: string }
  | { kind: "readiness"; value: "ready" | "offplan" }
  | { kind: "finance"; value: FinanceType }
  | { kind: "purpose"; value: string };

/** What the lead says now, as stored. */
export type LeadWants = {
  budgetMin: string | number | null;
  budgetMax: string | number | null;
  propertyTypes: PropertyType[];
  bedroomsMin: number | null;
  bedroomsMax: number | null;
  communityIds: string[];
  wantsReady: boolean | null;
  wantsOffplan: boolean | null;
  finance: FinanceType | null;
  purpose: string | null;
};

export type Community = { id: string; name: string; nameAr: string | null };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The community a name said on a call means: exact name first, then one that contains it (or it the name). */
export function matchCommunity(said: string, communities: Community[]): Community | null {
  const s = norm(said);
  if (s.length < 3) return null;
  const names = (c: Community) => [c.name, c.nameAr].filter((n): n is string => Boolean(n)).map(norm);
  const exact = communities.find((c) => names(c).includes(s));
  if (exact) return exact;
  const partial = communities.filter((c) => names(c).some((n) => n.length >= 4 && (n.includes(s) || s.includes(n))));
  // Prefer the closest length, so "Marina" doesn't pick "Dubai Marina Mall" over "Dubai Marina".
  partial.sort((a, b) => Math.abs(norm(a.name).length - s.length) - Math.abs(norm(b.name).length - s.length));
  return partial[0] ?? null;
}

const num = (v: string | number | null) => (v === null || v === "" ? null : Number(v));

/** Suggestions from a call's details, leaving out anything the lead already says. */
export function suggestionsFor(details: CallDetails | null, lead: LeadWants, communities: Community[]): CallSuggestion[] {
  if (!details) return [];
  const out: CallSuggestion[] = [];
  const min = num(lead.budgetMin);
  const max = num(lead.budgetMax);
  if (details.budgetMin && details.budgetMin !== min) out.push({ kind: "budgetMin", amount: details.budgetMin });
  if (details.budgetMax && details.budgetMax !== max) out.push({ kind: "budgetMax", amount: details.budgetMax });
  for (const type of details.propertyTypes ?? []) if (!lead.propertyTypes.includes(type)) out.push({ kind: "propertyType", type });
  if (details.bedrooms !== undefined && !(lead.bedroomsMin === details.bedrooms && lead.bedroomsMax === details.bedrooms))
    out.push({ kind: "bedrooms", n: details.bedrooms });
  if (details.community) {
    const c = matchCommunity(details.community, communities);
    if (c && !lead.communityIds.includes(c.id)) out.push({ kind: "community", id: c.id, name: c.name });
  }
  if (details.readiness === "ready" && !lead.wantsReady) out.push({ kind: "readiness", value: "ready" });
  if (details.readiness === "offplan" && !lead.wantsOffplan) out.push({ kind: "readiness", value: "offplan" });
  if (details.finance && details.finance !== lead.finance) out.push({ kind: "finance", value: details.finance });
  if (details.purpose && norm(details.purpose) !== norm(lead.purpose ?? "")) out.push({ kind: "purpose", value: details.purpose });
  return out;
}

/** A stable key for a suggestion, sent back by the button so the server can find it again. */
export function suggestionKey(s: CallSuggestion): string {
  switch (s.kind) {
    case "budgetMin":
    case "budgetMax":
      return `${s.kind}:${s.amount}`;
    case "propertyType":
      return `${s.kind}:${s.type}`;
    case "bedrooms":
      return `${s.kind}:${s.n}`;
    case "community":
      return `${s.kind}:${s.id}`;
    default:
      return `${s.kind}:${s.value}`;
  }
}

/** The lead's columns after applying one suggestion. */
export type LeadPatch = Partial<{
  budgetMin: string | null;
  budgetMax: string | null;
  propertyTypes: PropertyType[];
  bedroomsMin: number;
  bedroomsMax: number;
  communityIds: string[];
  wantsReady: boolean;
  wantsOffplan: boolean;
  finance: FinanceType;
  purpose: string;
}>;

export function applySuggestion(lead: LeadWants, s: CallSuggestion): LeadPatch {
  switch (s.kind) {
    case "budgetMin": {
      const max = num(lead.budgetMax);
      return { budgetMin: String(s.amount), ...(max !== null && max < s.amount ? { budgetMax: null } : {}) };
    }
    case "budgetMax": {
      const min = num(lead.budgetMin);
      return { budgetMax: String(s.amount), ...(min !== null && min > s.amount ? { budgetMin: null } : {}) };
    }
    case "propertyType":
      return { propertyTypes: [...lead.propertyTypes, s.type] };
    case "bedrooms":
      return { bedroomsMin: s.n, bedroomsMax: s.n };
    case "community":
      return { communityIds: [...lead.communityIds, s.id] };
    case "readiness":
      return s.value === "ready" ? { wantsReady: true } : { wantsOffplan: true };
    case "finance":
      return { finance: s.value };
    case "purpose":
      return { purpose: s.value };
  }
}
