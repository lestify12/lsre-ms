/**
 * Demonstration data for the Marketing Center. Everything here is fictional and flagged is_demo.
 * No integration is marked connected, and phone numbers received from WhatsApp stay "not verified".
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { sql } from "kysely";
import type { createDb } from "../src/lib/db/client";
import type { Json, SocialPlatform } from "../src/lib/db-types";

type Db = ReturnType<typeof createDb>;

/** Small deterministic random generator so the demo looks the same on every seed. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const DAY = 86_400_000;

/** A plain PNG (solid colour with a darker band), so demo posts have a real image to publish. */
function demoPng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    const band = y > height * 0.62 && y < height * 0.78 ? 0.55 : 1;
    for (let x = 0; x < width; x++) {
      raw[row + 1 + x * 3] = Math.round(rgb[0] * band);
      raw[row + 2 + x * 3] = Math.round(rgb[1] * band);
      raw[row + 3 + x * 3] = Math.round(rgb[2] * band);
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function storeDemoImage(rgb: [number, number, number]) {
  const key = `demo/${randomUUID()}.png`;
  const full = path.resolve(process.env.STORAGE_DIR ?? "./storage", key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, demoPng(480, 480, rgb));
  return key;
}

export async function seedMarketing(db: Db, users: { id: string; email: string; teamId: string | null }[], teamIds: string[]) {
  const now = new Date();
  const ago = (days: number, hours = 0) => new Date(now.getTime() - days * DAY - hours * 3_600_000);
  const ahead = (days: number, hour = 10) => {
    const d = new Date(now.getTime() + days * DAY);
    // hh:00 Dubai time
    d.setUTCHours(hour - 4, 0, 0, 0);
    return d;
  };
  const isoDay = (d: Date) => d.toISOString().slice(0, 10);
  const rand = rng(20261214);

  // Rows the migration creates; a --reset seed truncates them, so put them back.
  await db
    .insertInto("socialAccounts")
    .values(
      (["instagram_graph", "instagram_messaging", "facebook_graph", "facebook_lead_ads", "whatsapp_cloud", "meta_marketing"] as const).map((provider) => ({
        provider,
        platform: provider.startsWith("instagram") ? ("instagram" as const) : provider.startsWith("facebook") ? ("facebook" as const) : provider === "whatsapp_cloud" ? ("whatsapp" as const) : null,
      })),
    )
    .onConflict((oc) => oc.column("provider").doNothing())
    .execute();
  await db.insertInto("marketingSettings").values({ id: 1 }).onConflict((oc) => oc.column("id").doNothing()).execute();

  const mkUsers = await db
    .insertInto("users")
    .values([
      { email: "marketing.manager@lsre.example", fullName: "Rania Khoury", role: "marketing_manager", languages: ["English", "Arabic", "French"] },
      { email: "marketing.daniel@lsre.example", fullName: "Daniel Reyes", role: "marketing_agent", languages: ["English", "Spanish"] },
      { email: "marketing.mariam@lsre.example", fullName: "Mariam Al Suwaidi", fullNameAr: "مريم السويدي", role: "marketing_agent", languages: ["Arabic", "English"] },
    ])
    .returning(["id", "email"])
    .execute();
  const id = (email: string) => (mkUsers.find((u) => u.email === email) ?? users.find((u) => u.email === email))!.id;
  const rania = id("marketing.manager@lsre.example");
  const daniel = id("marketing.daniel@lsre.example");
  const mariam = id("marketing.mariam@lsre.example");
  const omar = id("ceo@lsre.example");
  const alex = id("agent.alex@lsre.example");
  const noura = id("agent.noura@lsre.example");
  const priya = id("agent.priya@lsre.example");
  const ivan = id("agent.ivan@lsre.example");

  const listing = await db.selectFrom("listings").select("id").orderBy("reference").executeTakeFirst();
  const project = await db.selectFrom("projects").select("id").orderBy("name").executeTakeFirst();

  await db
    .insertInto("agentAssignments")
    .values([
      { userId: daniel, platform: "instagram", createdBy: rania },
      { userId: daniel, platform: "facebook", createdBy: rania },
      { userId: mariam, platform: "whatsapp", createdBy: rania },
      { userId: mariam, platform: "instagram", createdBy: rania, isActive: false },
    ])
    .execute();

  // ---- Campaigns and their (demonstration) daily results ----
  type Seeded = { name: string; objective: "lead_generation" | "property_promotion" | "whatsapp_inquiries" | "website_traffic" | "brand_awareness"; platform: "instagram" | "facebook" | "instagram_facebook" | "whatsapp"; status: "draft" | "pending_approval" | "approved" | "active" | "paused" | "completed" | "rejected"; daily: number; total: number; start: number; end: number; by: string; listing?: boolean; project?: boolean; target?: string; audience: string };
  const seeded: Seeded[] = [
    { name: "Marina Sail 2BR — lead form", objective: "lead_generation", platform: "instagram_facebook", status: "active", daily: 350, total: 28000, start: -62, end: 18, by: daniel, listing: true, audience: "UAE residents 28–55, interested in Dubai Marina and waterfront living; English and Arabic." },
    { name: "Creek waterfront off-plan launch", objective: "property_promotion", platform: "instagram", status: "active", daily: 500, total: 36000, start: -45, end: 27, by: rania, project: true, audience: "Investors in the UAE, KSA and UK, 30–60, interested in off-plan and payment plans." },
    { name: "Downtown apartments — WhatsApp", objective: "whatsapp_inquiries", platform: "whatsapp", status: "paused", daily: 220, total: 13200, start: -80, end: 10, by: mariam, target: "1–2BR apartments, Downtown Dubai", audience: "Dubai residents 25–45 looking to buy their first home." },
    { name: "Q3 brand awareness", objective: "brand_awareness", platform: "facebook", status: "completed", daily: 180, total: 16200, start: -170, end: -80, by: rania, audience: "UAE, 25–60, interests: real estate, investing, relocation." },
    { name: "Palm villas — lead form", objective: "lead_generation", platform: "instagram_facebook", status: "pending_approval", daily: 600, total: 36000, start: 5, end: 65, by: daniel, target: "Frond villas, Palm Jumeirah", audience: "High-net-worth buyers in the UAE and Europe, 35–65." },
    { name: "Business Bay buyer guide — website", objective: "website_traffic", platform: "facebook", status: "draft", daily: 150, total: 4500, start: 12, end: 42, by: mariam, target: "Business Bay area guide", audience: "First-time buyers in Dubai, 25–40." },
    { name: "JVC studios — flash promotion", objective: "property_promotion", platform: "instagram", status: "rejected", daily: 400, total: 4000, start: 3, end: 13, by: daniel, target: "Studios in Jumeirah Village Circle", audience: "Young professionals in Dubai, 22–35." },
  ];
  const campaigns: { id: string; s: Seeded }[] = [];
  for (const [i, s] of seeded.entries()) {
    const approved = ["approved", "active", "paused", "completed"].includes(s.status);
    const row = await db
      .insertInto("marketingCampaigns")
      .values({
        reference: sql<string>`'C-' || lpad(nextval('marketing_campaign_ref_seq')::text, 6, '0')`,
        name: s.name,
        objective: s.objective,
        platform: s.platform,
        listingId: s.listing ? (listing?.id ?? null) : null,
        projectId: s.project ? (project?.id ?? null) : null,
        targetProperty: s.target ?? null,
        audience: s.audience,
        dailyBudget: String(s.daily),
        totalBudget: String(s.total),
        startDate: isoDay(new Date(now.getTime() + s.start * DAY)),
        endDate: isoDay(new Date(now.getTime() + s.end * DAY)),
        status: s.status,
        approvedBy: approved ? omar : null,
        approvedAt: approved ? ago(-s.start + 2) : null,
        activatedAt: approved && s.status !== "approved" ? ago(-s.start) : null,
        externalCampaignId: approved && s.status !== "approved" ? `mock_campaign_demo_${i + 1}` : null,
        createdBy: s.by,
        createdAt: ago(Math.max(-s.start, 0) + 6),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    campaigns.push({ id: row.id, s });
  }
  const campaign = (name: string) => campaigns.find((c) => c.s.name === name)!.id;

  const analytics: {
    campaignId: string; day: string; platform: SocialPlatform; impressions: number; reach: number; clicks: number; leads: number; spend: string; dealsWon: number; commission: string;
  }[] = [];
  for (const { id: cid, s } of campaigns) {
    if (!["active", "paused", "completed"].includes(s.status)) continue;
    const platforms: SocialPlatform[] = s.platform === "instagram_facebook" ? ["instagram", "facebook"] : s.platform === "whatsapp" ? ["facebook"] : [s.platform];
    const last = Math.min(s.end, s.status === "paused" ? -9 : -1);
    for (let d = s.start; d <= last; d++) {
      for (const p of platforms) {
        const share = 1 / platforms.length;
        const spend = s.daily * share * (0.86 + rand() * 0.14);
        const impressions = Math.round((spend / 0.045) * (0.8 + rand() * 0.4));
        const clicks = Math.round(impressions * (0.009 + rand() * 0.009));
        const leadRate = s.objective === "brand_awareness" ? 0.01 : s.objective === "website_traffic" ? 0.015 : 0.045;
        const leads = Math.round(clicks * leadRate * (0.6 + rand() * 0.8));
        const won = s.objective !== "brand_awareness" && rand() < 0.018 ? 1 : 0;
        analytics.push({
          campaignId: cid,
          day: isoDay(new Date(now.getTime() + d * DAY)),
          platform: p,
          impressions,
          reach: Math.round(impressions * (0.55 + rand() * 0.15)),
          clicks,
          leads,
          spend: spend.toFixed(2),
          dealsWon: won,
          commission: won ? String(Math.round((38000 + rand() * 60000) / 100) * 100) : "0",
        });
      }
    }
  }
  for (let i = 0; i < analytics.length; i += 500) await db.insertInto("campaignAnalytics").values(analytics.slice(i, i + 500)).execute();

  // ---- Social leads ----
  type L = {
    name: string; source: "instagram_dm" | "instagram_lead_ads" | "facebook_messenger" | "facebook_lead_ads" | "whatsapp" | "manual"; days: number;
    status: "new" | "contacted" | "qualified" | "follow_up" | "viewing_scheduled" | "negotiation" | "converted" | "lost"; to?: string; priority?: "low" | "medium" | "high" | "urgent";
    campaign?: string; ig?: string; fb?: string; email?: string; phone?: string; interest?: string; location?: string; budget?: number; beds?: number;
    timeline?: "immediately" | "within_3_months" | "within_6_months" | "within_12_months" | "browsing"; followUp?: number; lost?: string;
  };
  const MS = "Marina Sail 2BR — lead form";
  const CW = "Creek waterfront off-plan launch";
  const DT = "Downtown apartments — WhatsApp";
  const leadsData: L[] = [
    { name: "Hassan Farouk", source: "instagram_lead_ads", days: 0.2, status: "new", campaign: MS, email: "hassan.farouk@example.com", interest: "2BR with marina view", location: "Dubai Marina", budget: 2600000, beds: 2, timeline: "within_3_months" },
    { name: "Sofia Lindqvist", source: "instagram_dm", days: 0.5, status: "new", ig: "sofia.lindq", interest: "Off-plan 1BR at the Creek", location: "Dubai Creek Harbour", budget: 1500000, beds: 1, to: daniel },
    { name: "Ahmed Al Mansouri", source: "whatsapp", days: 1, status: "contacted", phone: "+971 50 000 1201", interest: "3BR apartment, Downtown", location: "Downtown Dubai", budget: 4200000, beds: 3, to: mariam, campaign: DT, followUp: 1, priority: "high" },
    { name: "Grace Okafor", source: "facebook_lead_ads", days: 2, status: "contacted", campaign: MS, email: "grace.okafor@example.com", interest: "Marina Sail 2BR", budget: 2450000, beds: 2, to: alex, followUp: -1 },
    { name: "Viktor Sokolov", source: "instagram_lead_ads", days: 3, status: "qualified", campaign: CW, email: "v.sokolov@example.com", interest: "Creek off-plan, 2BR, 60/40 plan", location: "Dubai Creek Harbour", budget: 2200000, beds: 2, timeline: "within_3_months", to: ivan, priority: "high", followUp: 2 },
    { name: "Layan Haddad", source: "instagram_dm", days: 3, status: "follow_up", ig: "layan.h", interest: "Townhouse for family", location: "Dubai Hills Estate", budget: 3800000, beds: 3, to: daniel, followUp: 0 },
    { name: "Tom Becker", source: "facebook_messenger", days: 4, status: "contacted", fb: "facebook.com/tom.becker.demo", interest: "Investment studio", location: "Jumeirah Village Circle", budget: 750000, beds: 0, to: daniel, timeline: "within_6_months" },
    { name: "Fatma Yilmaz", source: "whatsapp", days: 5, status: "viewing_scheduled", phone: "+971 55 000 3302", interest: "2BR Downtown, Burj view", location: "Downtown Dubai", budget: 3100000, beds: 2, to: priya, campaign: DT, followUp: 2, priority: "high" },
    { name: "Rohan Kapoor", source: "manual", days: 6, status: "qualified", email: "rohan.kapoor@example.com", phone: "+971 52 000 4410", interest: "Off-plan villa, payment plan", location: "Dubai Hills Estate", budget: 5500000, beds: 4, to: ivan, timeline: "within_6_months" },
    { name: "Chloe Martin", source: "facebook_lead_ads", days: 7, status: "lost", campaign: MS, email: "chloe.martin@example.com", interest: "Rental, not buying", lost: "Looking to rent, not buy" },
    { name: "Khalid Rahman", source: "instagram_lead_ads", days: 8, status: "negotiation", campaign: CW, email: "k.rahman@example.com", interest: "Creek 3BR, high floor", location: "Dubai Creek Harbour", budget: 3400000, beds: 3, to: ivan, priority: "urgent", followUp: 1 },
    { name: "Elena Popescu", source: "instagram_dm", days: 9, status: "contacted", ig: "elena.pop", interest: "Palm apartment", location: "Palm Jumeirah", budget: 4800000, beds: 2 },
    { name: "Yusuf Demir", source: "whatsapp", days: 10, status: "new", phone: "+971 50 000 5523", interest: "Any 1BR under 1.2M" , budget: 1200000, beds: 1, campaign: DT },
    { name: "Aisha Bello", source: "facebook_messenger", days: 12, status: "follow_up", fb: "facebook.com/aisha.bello.demo", interest: "Business Bay 1BR", location: "Business Bay", budget: 1350000, beds: 1, to: priya, followUp: -2 },
    { name: "Marco Ricci", source: "instagram_lead_ads", days: 14, status: "converted", campaign: MS, email: "marco.ricci@example.com", interest: "Marina Sail 2BR", location: "Dubai Marina", budget: 2500000, beds: 2, to: alex },
    { name: "Nadia Petrova", source: "instagram_lead_ads", days: 18, status: "converted", campaign: CW, email: "nadia.petrova@example.com", interest: "Creek 1BR off-plan", location: "Dubai Creek Harbour", budget: 1400000, beds: 1, to: ivan },
    { name: "Samuel Mensah", source: "facebook_lead_ads", days: 21, status: "lost", campaign: MS, email: "samuel.mensah@example.com", lost: "Budget too low for the area", budget: 900000 },
    { name: "Hind Al Qasimi", source: "whatsapp", days: 25, status: "qualified", phone: "+971 56 000 6634", interest: "Villa, Arabian Ranches", location: "Arabian Ranches", budget: 4500000, beds: 4, to: noura, timeline: "within_12_months" },
    { name: "Oliver Grant", source: "manual", days: 33, status: "converted", email: "oliver.grant@example.com", phone: "+971 54 000 7745", interest: "Penthouse, Downtown", location: "Downtown Dubai", budget: 9000000, beds: 4, to: priya },
  ];
  // Older leads for the monthly chart (one to five a month over the last year).
  const olderNames = ["Mei Lin", "Pedro Alves", "Zainab Musa", "Lukas Weber", "Amira Saleh", "George Papadopoulos", "Ines Duarte", "Rami Aziz", "Hannah Schmidt", "Kofi Asante", "Leila Moradi", "Daniel Novak", "Sara Ibrahim", "Jonas Berg", "Priyanka Rao", "Igor Lebedev", "Mona Hamdan", "Felix Wagner", "Tariq Jameel", "Anya Volkova", "Ben Carter", "Noor Hassan", "Paula Gomez", "Ali Reza"];
  const olderSources: L["source"][] = ["instagram_lead_ads", "instagram_dm", "facebook_lead_ads", "whatsapp", "facebook_messenger", "manual"];
  olderNames.forEach((name, i) => {
    leadsData.push({
      name,
      source: olderSources[i % olderSources.length]!,
      days: 40 + Math.round(i * 13 + rand() * 8),
      status: i % 4 === 0 ? "lost" : i % 3 === 0 ? "qualified" : "contacted",
      lost: i % 4 === 0 ? "No reply after three attempts" : undefined,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`,
      to: [daniel, mariam, alex, priya][i % 4],
      interest: ["1BR apartment", "Off-plan investment", "Family villa", "Studio for rental yield"][i % 4],
      budget: [1200000, 1800000, 4200000, 700000][i % 4],
      campaign: i % 3 === 0 ? "Q3 brand awareness" : undefined,
    });
  });

  const contactTeam = (uid: string | undefined) => users.find((u) => u.id === uid)?.teamId ?? teamIds[0]!;
  const leadIds: Record<string, string> = {};
  for (const l of leadsData) {
    let convertedLeadId: string | null = null;
    if (l.status === "converted") {
      const contact = await db
        .insertInto("contacts")
        .values({ kind: "individual", fullName: l.name, email: l.email ?? null, primaryPhone: l.phone ?? null, source: "meta_ads", ownerUserId: l.to ?? null })
        .returning("id")
        .executeTakeFirstOrThrow();
      const crm = await db
        .insertInto("leads")
        .values({
          contactId: contact.id,
          leadType: l.interest?.toLowerCase().includes("off-plan") ? "offplan_buyer" : "secondary_buyer",
          source: "meta_ads",
          status: "contacted",
          ownerUserId: l.to ?? null,
          teamId: contactTeam(l.to),
          assignedAt: ago(l.days - 1),
          budgetMax: l.budget ? String(l.budget) : null,
          bedroomsMin: l.beds ?? null,
          bedroomsMax: l.beds ?? null,
          enquiry: [l.interest, l.location].filter(Boolean).join(" · "),
          createdAt: ago(l.days - 1),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      convertedLeadId = crm.id;
    }
    const createdAt = ago(l.days, 2);
    const row = await db
      .insertInto("marketingLeads")
      .values({
        reference: sql<string>`'ML-' || lpad(nextval('marketing_lead_ref_seq')::text, 6, '0')`,
        fullName: l.name,
        phone: l.phone ?? null,
        email: l.email ?? null,
        instagramUsername: l.ig ?? null,
        facebookProfile: l.fb ?? null,
        source: l.source,
        campaignId: l.campaign ? campaign(l.campaign) : null,
        listingId: l.campaign === MS ? (listing?.id ?? null) : null,
        projectId: l.campaign === CW ? (project?.id ?? null) : null,
        interestedProperty: l.interest ?? null,
        propertyLocation: l.location ?? null,
        budgetMax: l.budget ? String(l.budget) : null,
        bedrooms: l.beds ?? null,
        timeline: l.timeline ?? null,
        assignedUserId: l.to ?? null,
        status: l.status,
        priority: l.priority ?? "medium",
        lastContactAt: l.status === "new" ? null : ago(Math.max(l.days - 1, 0.1)),
        nextFollowUpAt: l.followUp !== undefined ? new Date(now.getTime() + l.followUp * DAY + 2 * 3_600_000) : null,
        followUpNote: l.followUp !== undefined ? "Call back about viewing times" : null,
        lostReason: l.lost ?? null,
        convertedLeadId,
        convertedAt: convertedLeadId ? ago(l.days - 1) : null,
        externalLeadId: l.source.endsWith("lead_ads") ? `demo_lead_${randomUUID()}` : null,
        isDemo: true,
        createdBy: l.source === "manual" ? (l.to ?? rania) : null,
        createdAt,
        updatedAt: createdAt,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    leadIds[l.name] = row.id;
    await db.insertInto("marketingActivities").values({ entityType: "lead", entityId: row.id, action: "created", details: JSON.stringify({ source: l.source }) as unknown as Json, actorId: l.source === "manual" ? (l.to ?? rania) : null, createdAt }).execute();
    if (l.to) {
      await db.insertInto("marketingLeadAssignments").values({ marketingLeadId: row.id, toUserId: l.to, reason: "assigned", createdBy: rania, createdAt: new Date(createdAt.getTime() + 600_000) }).execute();
      await db.insertInto("marketingActivities").values({ entityType: "lead", entityId: row.id, action: "assigned", actorId: rania, details: JSON.stringify({ to: null }) as unknown as Json, createdAt: new Date(createdAt.getTime() + 600_000) }).execute();
    }
    if (l.status === "converted") {
      await db.insertInto("marketingActivities").values({ entityType: "lead", entityId: row.id, action: "converted", actorId: l.to ?? rania, createdAt: ago(l.days - 1) }).execute();
    }
  }

  // ---- Conversations ----
  type C = {
    name: string; platform: SocialPlatform; username?: string; phone?: string; to?: string; status?: "open" | "closed"; lead?: string; unread?: number;
    msgs: [dir: "in" | "out", minutesAgo: number, body: string][];
  };
  const convs: C[] = [
    { name: "Sofia Lindqvist", platform: "instagram", username: "sofia.lindq", to: daniel, lead: "Sofia Lindqvist", unread: 1, msgs: [
      ["in", 760, "Hi! Saw your reel about the Creek launch. Are there still 1 bedrooms available?"],
      ["out", 742, "Hi Sofia, yes, a few 1BRs are still available on mid floors. Would you like the floor plans and payment plan?"],
      ["in", 25, "Yes please. And is the handover date confirmed?"],
    ] },
    { name: "Ahmed Al Mansouri", platform: "whatsapp", phone: "+971 50 000 1201", to: mariam, lead: "Ahmed Al Mansouri", msgs: [
      ["in", 1500, "السلام عليكم، أبحث عن شقة ثلاث غرف في وسط المدينة"],
      ["out", 1490, "وعليكم السلام أستاذ أحمد، لدينا عدة خيارات. ما الميزانية التقريبية؟"],
      ["in", 1460, "حوالي 4 ملايين"],
      ["out", 1455, "ممتاز، سأرسل لك ثلاثة خيارات اليوم. هل يناسبك موعد معاينة يوم الخميس؟"],
    ] },
    { name: "Layan Haddad", platform: "instagram", username: "layan.h", to: daniel, lead: "Layan Haddad", msgs: [
      ["in", 4300, "Do you have townhouses in Dubai Hills? 3 bedrooms"],
      ["out", 4280, "Hi Layan, we do. Two are on the market now. Can I call you to go through them?"],
      ["in", 4100, "Please message here first, I'm at work"],
      ["out", 4090, "Of course. Sending details of both now: 3BR + maid, 2,400 sq ft, and a corner unit with a bigger garden."],
    ] },
    { name: "Tom Becker", platform: "facebook", username: "Tom Becker", to: daniel, lead: "Tom Becker", msgs: [
      ["in", 5800, "Hello, what yields are you seeing for JVC studios?"],
      ["out", 5760, "Hi Tom, gross yields on recent JVC studio rentals have been around 7–8%. I can share three examples."],
    ] },
    { name: "Fatma Yilmaz", platform: "whatsapp", phone: "+971 55 000 3302", to: priya, lead: "Fatma Yilmaz", msgs: [
      ["in", 7300, "Hi, interested in the Downtown 2BR ad"],
      ["out", 7280, "Hi Fatma, thanks for reaching out. Would Saturday 11am work for a viewing?"],
      ["in", 7250, "Saturday is fine"],
    ] },
    { name: "Elena Popescu", platform: "instagram", username: "elena.pop", lead: "Elena Popescu", unread: 2, msgs: [
      ["in", 180, "Hello, is the Palm apartment in your story still available?"],
      ["in", 176, "Also, does it come with two parking spaces?"],
    ] },
    { name: "Yusuf Demir", platform: "whatsapp", phone: "+971 50 000 5523", lead: "Yusuf Demir", unread: 1, msgs: [
      ["in", 95, "Hi, saw your ad. Anything 1 bedroom under 1.2M?"],
    ] },
    { name: "Aisha Bello", platform: "facebook", username: "Aisha Bello", to: priya, lead: "Aisha Bello", msgs: [
      ["in", 17000, "Hi, looking for a 1BR in Business Bay"],
      ["out", 16900, "Hi Aisha, I have two options in your range. When are you free for a call?"],
    ] },
    { name: "James O'Neill", platform: "facebook", username: "James O'Neill", unread: 1, msgs: [
      ["in", 40, "Hi there, do you help with mortgages for non-residents?"],
    ] },
    { name: "Reem Al Falasi", platform: "instagram", username: "reem.falasi", unread: 1, msgs: [
      ["in", 12, "مرحبا، هل يوجد مشاريع على الخارطة بخطة دفع بعد التسليم؟"],
    ] },
    { name: "Lucas Moreau", platform: "instagram", username: "lucas.moreau", to: daniel, status: "closed", msgs: [
      ["in", 30000, "Just wanted to say great video tour!"],
      ["out", 29900, "Thank you Lucas! Let us know if you're ever looking."],
    ] },
    { name: "Priyanka Nair", platform: "whatsapp", phone: "+971 52 000 8856", to: mariam, msgs: [
      ["in", 2900, "Can you send me the brochure for the Creek project?"],
      ["out", 2880, "Sure Priyanka, here is the brochure and the payment plan summary."],
      ["in", 2700, "Thanks, will review with my husband"],
    ] },
  ];
  const convIds: Record<string, string> = {};
  for (const c of convs) {
    const contact = await db
      .insertInto("socialContacts")
      .values({
        platform: c.platform,
        displayName: c.name,
        username: c.platform === "whatsapp" ? null : (c.username ?? null),
        phone: c.platform === "whatsapp" ? (c.phone ?? null) : null,
        phoneVerified: false,
        externalUserId: `demo_${c.platform}_${randomUUID()}`,
        marketingLeadId: c.lead ? leadIds[c.lead] ?? null : null,
        isDemo: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const first = c.msgs[0]!;
    const last = c.msgs[c.msgs.length - 1]!;
    const lastIn = [...c.msgs].reverse().find((m) => m[0] === "in")!;
    const at = (min: number) => new Date(now.getTime() - min * 60_000);
    const conv = await db
      .insertInto("socialConversations")
      .values({
        platform: c.platform,
        socialContactId: contact.id,
        assignedUserId: c.to ?? null,
        status: c.status ?? "open",
        unreadCount: c.unread ?? 0,
        lastMessageAt: at(last[1]),
        lastInboundAt: at(lastIn[1]),
        lastMessagePreview: last[2].slice(0, 160),
        closedAt: c.status === "closed" ? at(last[1] - 60) : null,
        externalThreadId: `demo_thread_${randomUUID()}`,
        isDemo: true,
        createdAt: at(first[1]),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    convIds[c.name] = conv.id;
    await db
      .insertInto("socialMessages")
      .values(
        c.msgs.map(([dir, min, body]) => ({
          conversationId: conv.id,
          direction: dir === "in" ? ("inbound" as const) : ("outbound" as const),
          body,
          delivery: dir === "in" ? ("received" as const) : ("simulated" as const),
          sentBy: dir === "out" ? (c.to ?? daniel) : null,
          sentAt: at(min),
          createdAt: at(min),
        })),
      )
      .execute();
    await db.insertInto("marketingActivities").values({ entityType: "conversation", entityId: conv.id, action: "created", details: JSON.stringify({ platform: c.platform }) as unknown as Json, createdAt: at(first[1]) }).execute();
    const out = c.msgs.filter((x) => x[0] === "out");
    if (out.length > 0) {
      await db.insertInto("marketingActivities").values({ entityType: "conversation", entityId: conv.id, action: "message_sent", actorId: c.to ?? daniel, details: JSON.stringify({ simulated: true }) as unknown as Json, createdAt: at(out[out.length - 1]![1]) }).execute();
    }
  }

  // Tags and notes
  const tags = await db
    .insertInto("marketingTags")
    .values([{ name: "Arabic speaker", createdBy: rania }, { name: "Investor", createdBy: rania }, { name: "Hot", createdBy: rania }, { name: "Overseas buyer", createdBy: rania }])
    .returning(["id", "name"])
    .execute();
  const tag = (n: string) => tags.find((t) => t.name === n)!.id;
  await db
    .insertInto("marketingTagLinks")
    .values([
      { tagId: tag("Arabic speaker"), entityType: "conversation", entityId: convIds["Ahmed Al Mansouri"]!, createdBy: mariam },
      { tagId: tag("Hot"), entityType: "conversation", entityId: convIds["Fatma Yilmaz"]!, createdBy: priya },
      { tagId: tag("Investor"), entityType: "lead", entityId: leadIds["Viktor Sokolov"]!, createdBy: ivan },
      { tagId: tag("Overseas buyer"), entityType: "lead", entityId: leadIds["Viktor Sokolov"]!, createdBy: ivan },
      { tagId: tag("Hot"), entityType: "lead", entityId: leadIds["Khalid Rahman"]!, createdBy: ivan },
      { tagId: tag("Arabic speaker"), entityType: "lead", entityId: leadIds["Ahmed Al Mansouri"]!, createdBy: mariam },
    ])
    .execute();
  await db
    .insertInto("internalNotes")
    .values([
      { entityType: "conversation", entityId: convIds["Ahmed Al Mansouri"]!, body: "Prefers Arabic. Wants a high floor, no Burj view needed.", createdBy: mariam, createdAt: ago(1) },
      { entityType: "lead", entityId: leadIds["Khalid Rahman"]!, body: "Asked for 5% discount on the 3BR; developer said no, offering DLD fee waiver instead.", createdBy: ivan, createdAt: ago(2) },
      { entityType: "lead", entityId: leadIds["Viktor Sokolov"]!, body: "Lives in London; available for video calls after 6pm Dubai time.", createdBy: ivan, createdAt: ago(3) },
    ])
    .execute();

  // ---- Posts ----
  const blue: [number, number, number] = [96, 126, 170];
  const sand: [number, number, number] = [196, 170, 132];
  const teal: [number, number, number] = [92, 150, 146];
  type P = {
    title: string; caption: string; tags: string[]; platforms: ("instagram" | "facebook")[]; status: "draft" | "pending_approval" | "approved" | "scheduled" | "published" | "rejected" | "failed";
    at?: Date; by: string; campaign?: string; image?: [number, number, number]; placeholder?: string; failure?: string;
  };
  const posts: P[] = [
    { title: "Marina Sail 2BR — carousel", caption: "Wake up to the marina. Vacant 2-bedroom in Marina Sail Tower, 1,320 sq ft, full marina view. Message us to book a viewing.", tags: ["DubaiMarina", "DubaiRealEstate", "ForSale"], platforms: ["instagram", "facebook"], status: "published", at: ago(12, -3), by: daniel, campaign: MS, image: blue },
    { title: "Creek launch — teaser", caption: "Something new is rising at Dubai Creek Harbour. Register your interest for early access to floor plans and payment plans.", tags: ["DubaiCreekHarbour", "OffPlan", "NewLaunch"], platforms: ["instagram"], status: "published", at: ago(9, -4), by: rania, campaign: CW, image: teal },
    { title: "Market update — November", caption: "November in numbers: transactions, average prices per sq ft and the communities to watch. Full update on our website.", tags: ["DubaiProperty", "MarketUpdate"], platforms: ["facebook"], status: "published", at: ago(5, -2), by: mariam, image: sand },
    { title: "Creek launch — payment plan", caption: "60/40 payment plan, 10% on booking. Ask us for the full schedule.", tags: ["OffPlan", "PaymentPlan"], platforms: ["instagram", "facebook"], status: "scheduled", at: ahead(2, 11), by: rania, campaign: CW, image: teal },
    { title: "Weekend viewings — Downtown", caption: "Open viewings this weekend in Downtown Dubai. 1–3 bedroom apartments. Reply to book a slot.", tags: ["DowntownDubai", "OpenHouse"], platforms: ["facebook"], status: "scheduled", at: ahead(4, 9), by: mariam, image: sand },
    { title: "Buyer's guide — fees explained", caption: "DLD fee, agency fee, trustee fee, mortgage registration: what buyers pay on a Dubai resale, explained in one post.", tags: ["DubaiRealEstate", "BuyersGuide"], platforms: ["instagram", "facebook"], status: "approved", by: daniel, image: blue },
    { title: "Palm villas — teaser reel", caption: "Beachfront living on the Palm. Coming soon.", tags: ["PalmJumeirah", "Luxury"], platforms: ["instagram"], status: "pending_approval", at: ahead(8, 18), by: daniel, placeholder: "Reel: drone shot of the frond at sunset, 15 seconds" },
    { title: "Team intro — Off-plan desk", caption: "Meet the team behind our off-plan desk.", tags: ["MeetTheTeam"], platforms: ["facebook"], status: "pending_approval", by: mariam, placeholder: "Group photo of the off-plan team in the office" },
    { title: "JVC studios — flash offer", caption: "Studios from AED 650k — this week only!!!", tags: ["JVC", "Offer"], platforms: ["instagram"], status: "rejected", by: daniel, placeholder: "Photo of a furnished JVC studio" },
    { title: "Ramadan greeting", caption: "Ramadan Kareem from all of us at LSRE.", tags: ["RamadanKareem"], platforms: ["instagram", "facebook"], status: "draft", by: mariam, placeholder: "Calligraphy artwork, brand colours" },
    { title: "Client story — first home", caption: "How Grace found her first home in Dubai Marina in three weeks.", tags: ["ClientStory"], platforms: ["instagram"], status: "failed", at: ago(2, -1), by: daniel, placeholder: "Photo of the client at handover (consent needed)", failure: "instagram: instagram_needs_media" },
    { title: "Business Bay guide — post", caption: "Thinking about Business Bay? Our area guide covers prices, service charges and the best buildings.", tags: ["BusinessBay"], platforms: ["facebook"], status: "draft", at: ahead(14, 10), by: mariam },
  ];
  for (const p of posts) {
    const approved = ["approved", "scheduled", "published", "failed"].includes(p.status);
    const createdAt = p.at && p.at < now ? new Date(p.at.getTime() - 3 * DAY) : ago(2);
    const post = await db
      .insertInto("marketingPosts")
      .values({
        title: p.title,
        caption: p.caption,
        hashtags: p.tags,
        platforms: p.platforms,
        campaignId: p.campaign ? campaign(p.campaign) : null,
        status: p.status,
        scheduledAt: p.at ?? null,
        publishedAt: p.status === "published" ? p.at : null,
        failureReason: p.failure ?? null,
        approvedBy: approved ? (p.by === rania ? omar : rania) : null,
        approvedAt: approved ? new Date(createdAt.getTime() + DAY) : null,
        createdBy: p.by,
        createdAt,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    if (p.image) {
      await db.insertInto("postMedia").values({ postId: post.id, kind: "image", storageKey: await storeDemoImage(p.image), mimeType: "image/png", description: "Demo image", createdBy: p.by }).execute();
    }
    if (p.placeholder) await db.insertInto("postMedia").values({ postId: post.id, kind: "placeholder", description: p.placeholder, createdBy: p.by }).execute();
    if (p.status === "published" || p.status === "scheduled" || p.status === "failed") {
      await db
        .insertInto("contentSchedules")
        .values(
          p.platforms.map((platform) => ({
            postId: post.id,
            platform,
            scheduledAt: p.at!,
            status: p.status === "published" ? "published" : p.status === "failed" ? "failed" : "scheduled",
            simulated: true,
            externalPostId: p.status === "published" ? `mock_${platform}_post_demo_${randomUUID()}` : null,
            error: p.status === "failed" ? "instagram_needs_media" : null,
            attemptedAt: p.status === "scheduled" ? null : p.at!,
          })),
        )
        .execute();
    }
    await db.insertInto("marketingActivities").values({ entityType: "post", entityId: post.id, action: "created", actorId: p.by, createdAt }).execute();
    if (p.status === "published") {
      await db.insertInto("marketingActivities").values({ entityType: "post", entityId: post.id, action: "published", details: JSON.stringify({ simulated: true }) as unknown as Json, createdAt: p.at! }).execute();
    }
    // Approval trail
    if (p.status !== "draft") {
      const decided = p.status !== "pending_approval";
      const decider = p.by === rania ? omar : rania;
      const status = p.status === "rejected" ? "rejected" : decided ? "approved" : "pending";
      const requestedAt = new Date(createdAt.getTime() + 2 * 3_600_000);
      const ap = await db
        .insertInto("marketingApprovals")
        .values({
          kind: "post",
          postId: post.id,
          status,
          summary: p.title,
          requestedBy: p.by,
          decidedBy: decided ? decider : null,
          decisionComment: p.status === "rejected" ? "Tone is too pushy and the price claim needs a permit number. Please rework." : null,
          requestedAt,
          decidedAt: decided ? new Date(requestedAt.getTime() + 20 * 3_600_000) : null,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await db.insertInto("approvalHistory").values({ approvalId: ap.id, action: "submitted", actorId: p.by, createdAt: requestedAt }).execute();
      if (decided) {
        await db
          .insertInto("approvalHistory")
          .values({ approvalId: ap.id, action: status, actorId: decider, comment: p.status === "rejected" ? "Tone is too pushy and the price claim needs a permit number. Please rework." : null, createdAt: new Date(requestedAt.getTime() + 20 * 3_600_000) })
          .execute();
      }
    }
  }

  // Campaign approvals (approved ones, the pending one, the rejected one) and a pending budget change.
  for (const { id: cid, s } of campaigns) {
    if (s.status === "draft") continue;
    const requestedAt = ago(Math.max(-s.start, 0) + 5);
    const decided = s.status !== "pending_approval";
    const status = s.status === "rejected" ? "rejected" : decided ? "approved" : "pending";
    const comment = s.status === "rejected" ? "A ten-day flash sale at this budget will not pay back; fold it into the JVC always-on campaign instead." : null;
    const ap = await db
      .insertInto("marketingApprovals")
      .values({
        kind: "campaign",
        campaignId: cid,
        status,
        summary: s.name,
        payload: JSON.stringify({ dailyBudget: s.daily, totalBudget: s.total }) as unknown as Json,
        requestedBy: s.by,
        decidedBy: decided ? omar : null,
        decisionComment: comment,
        requestedAt,
        decidedAt: decided ? new Date(requestedAt.getTime() + DAY) : null,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await db.insertInto("approvalHistory").values({ approvalId: ap.id, action: "submitted", actorId: s.by, createdAt: requestedAt }).execute();
    if (decided) await db.insertInto("approvalHistory").values({ approvalId: ap.id, action: status, actorId: omar, comment, createdAt: new Date(requestedAt.getTime() + DAY) }).execute();
  }
  const ms = campaigns.find((c) => c.s.name === MS)!;
  const budget = await db
    .insertInto("marketingApprovals")
    .values({
      kind: "budget_change",
      campaignId: ms.id,
      status: "pending",
      summary: ms.s.name,
      payload: JSON.stringify({ old: { dailyBudget: 350, totalBudget: 28000 }, new: { dailyBudget: 450, totalBudget: 32000 } }) as unknown as Json,
      requestNote: "Cost per lead is below target; adding budget for the last three weeks.",
      requestedBy: daniel,
      requestedAt: ago(0, 5),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db.insertInto("approvalHistory").values({ approvalId: budget.id, action: "submitted", actorId: daniel, comment: "Cost per lead is below target; adding budget for the last three weeks.", createdAt: ago(0, 5) }).execute();
  await db.insertInto("marketingActivities").values({ entityType: "campaign", entityId: ms.id, action: "budget_change_requested", actorId: daniel, createdAt: ago(0, 5) }).execute();
}
