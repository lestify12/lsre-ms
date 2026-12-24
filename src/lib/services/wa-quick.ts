import "server-only";
import { sql } from "kysely";
import { getDb } from "@/lib/db";
import { getMessages } from "@/i18n/messages";
import { greetingName, listingMessage, slotsMessage, viewingSlots, type ClientLang, type QuickListing } from "@/lib/wa-quick";

export type QuickReplyListing = { id: string; label: string; sub: string; match: boolean; text: string };
export type QuickReplies = { slotsText: string | null; listings: QuickReplyListing[] };

/** Where listing links point: the public website. */
function siteUrl() {
  return (process.env.PUBLIC_SITE_URL ?? "https://test.luxesignaturerealestate.com").replace(/\/+$/, "");
}

/**
 * The ready-written messages behind the chat's quick buttons, in the client's language: the agent's next free viewing
 * times, and the active listings (best matches for the lead first). The caller has already checked chat access.
 */
export async function quickReplies(leadId: string, fallbackAgentId: string): Promise<QuickReplies> {
  const db = getDb();
  const lead = await db
    .selectFrom("leads")
    .innerJoin("contacts", "contacts.id", "leads.contactId")
    .select([
      "leads.ownerUserId",
      "leads.bedroomsMin",
      "leads.bedroomsMax",
      "leads.budgetMin",
      "leads.budgetMax",
      "leads.purpose",
      sql<string[]>`leads.community_ids::text[]`.as("communityIds"),
      sql<string[]>`leads.property_types::text[]`.as("propertyTypes"),
      "contacts.fullName",
      "contacts.preferredLanguage",
    ])
    .where("leads.id", "=", leadId)
    .executeTakeFirst();
  if (!lead) return { slotsText: null, listings: [] };
  const lang: ClientLang = lead.preferredLanguage === "ar" ? "ar" : "en";
  const name = greetingName(lead.fullName);

  const now = new Date();
  const busy = await db
    .selectFrom("activities")
    .select("dueAt")
    .where("userId", "=", lead.ownerUserId ?? fallbackAgentId)
    .where("completedAt", "is", null)
    .where("dueAt", ">=", now)
    .where("dueAt", "<", new Date(now.getTime() + 15 * 86_400_000))
    .execute();
  const slots = viewingSlots(busy.map((b) => new Date(b.dueAt!)), now);

  const rows = await db
    .selectFrom("listings as l")
    .innerJoin("properties as p", "p.id", "l.propertyId")
    .innerJoin("communities as c", "c.id", "p.communityId")
    .leftJoin("buildings as b", "b.id", "p.buildingId")
    .select([
      "l.id",
      "l.reference",
      "l.purpose",
      "l.askingPrice",
      "l.titleEn",
      "l.titleAr",
      "p.propertyType",
      "p.bedrooms",
      "p.sizeSqft",
      "p.communityId",
      "c.name as community",
      "c.nameAr as communityAr",
      "b.name as building",
      (eb) =>
        eb
          .exists(
            eb
              .selectFrom("listingPublications as w")
              .select("w.listingId")
              .whereRef("w.listingId", "=", "l.id")
              .where("w.portal", "=", "website")
              .where("w.status", "=", "published"),
          )
          .as("onWebsite"),
    ])
    .where("l.status", "=", "active")
    .orderBy("l.updatedAt", "desc")
    .limit(60)
    .execute();

  const m = getMessages(lang);
  const min = lead.budgetMin === null ? null : Number(lead.budgetMin);
  const max = lead.budgetMax === null ? null : Number(lead.budgetMax);
  const scored = rows.map((r) => {
    const price = Number(r.askingPrice);
    const beds = r.bedrooms;
    let score = 0;
    if (lead.communityIds.includes(r.communityId)) score += 3;
    if (lead.propertyTypes.includes(r.propertyType)) score += 2;
    if (beds !== null && (lead.bedroomsMin ?? -1) <= beds && beds <= (lead.bedroomsMax ?? 99) && (lead.bedroomsMin !== null || lead.bedroomsMax !== null)) score += 2;
    if ((min !== null || max !== null) && price >= (min ?? 0) * 0.9 && price <= (max ?? Infinity) * 1.1) score += 2;
    if (lead.purpose && lead.purpose === r.purpose) score += 1;
    const place = [r.building, lang === "ar" && r.communityAr ? r.communityAr : r.community].filter(Boolean).join(lang === "ar" ? "، " : ", ");
    const q: QuickListing = {
      reference: r.reference,
      purpose: r.purpose,
      title: (lang === "ar" ? r.titleAr : r.titleEn) ?? null,
      typeLabel: m.enums.propertyType[r.propertyType],
      bedrooms: beds,
      sizeSqft: r.sizeSqft === null ? null : Number(r.sizeSqft),
      price,
      place,
      url: r.onWebsite ? `${siteUrl()}/properties/${encodeURIComponent(r.reference)}` : null,
    };
    const en = getMessages("en");
    return {
      score,
      item: {
        id: r.id,
        label: r.titleEn ?? `${beds === 0 ? en.listings.studio : beds !== null ? `${beds} BR` : ""} ${en.enums.propertyType[r.propertyType]}`.trim(),
        sub: `${r.reference} · ${[r.building, r.community].filter(Boolean).join(", ")} · AED ${price.toLocaleString("en-US")}`,
        match: score >= 5,
        text: listingMessage(lang, q),
      },
    };
  });
  scored.sort((a, b) => b.score - a.score);
  return { slotsText: slots.length ? slotsMessage(lang, name, slots) : null, listings: scored.map((s) => s.item) };
}
