import { describe, expect, it } from "vitest";
import { applySuggestion, matchCommunity, suggestionKey, suggestionsFor, type LeadWants } from "@/lib/services/call-suggestions";

const empty: LeadWants = {
  budgetMin: null,
  budgetMax: null,
  propertyTypes: [],
  bedroomsMin: null,
  bedroomsMax: null,
  communityIds: [],
  wantsReady: null,
  wantsOffplan: null,
  finance: null,
  purpose: null,
};
const communities = [
  { id: "m", name: "Dubai Marina", nameAr: "دبي مارينا" },
  { id: "mm", name: "Dubai Marina Mall Residences", nameAr: null },
  { id: "jvc", name: "Jumeirah Village Circle", nameAr: null },
];

describe("call suggestions", () => {
  it("suggests what the lead doesn't say yet", () => {
    const s = suggestionsFor({ budgetMax: 500000, propertyTypes: ["apartment"], bedrooms: 2, community: "marina", finance: "cash" }, empty, communities);
    expect(s.map(suggestionKey)).toEqual(["budgetMax:500000", "propertyType:apartment", "bedrooms:2", "community:m", "finance:cash"]);
  });

  it("hides what already matches", () => {
    const lead: LeadWants = { ...empty, budgetMax: "500000.00", propertyTypes: ["apartment"], bedroomsMin: 2, bedroomsMax: 2, communityIds: ["m"], finance: "cash", purpose: "Investment" };
    expect(suggestionsFor({ budgetMax: 500000, propertyTypes: ["apartment"], bedrooms: 2, community: "Dubai Marina", finance: "cash", purpose: "investment" }, lead, communities)).toEqual([]);
  });

  it("matches communities by name, in Arabic too, and skips unknown ones", () => {
    expect(matchCommunity("JVC", communities)).toBeNull();
    expect(matchCommunity("Jumeirah Village Circle", communities)?.id).toBe("jvc");
    expect(matchCommunity("دبي مارينا", communities)?.id).toBe("m");
    expect(matchCommunity("Atlantis", communities)).toBeNull();
  });

  it("clears a budget floor above the new ceiling", () => {
    expect(applySuggestion({ ...empty, budgetMin: "2000000" }, { kind: "budgetMax", amount: 500000 })).toEqual({ budgetMax: "500000", budgetMin: null });
    expect(applySuggestion({ ...empty, propertyTypes: ["villa"] }, { kind: "propertyType", type: "townhouse" })).toEqual({ propertyTypes: ["villa", "townhouse"] });
  });
});
