import "server-only";
import { sql } from "kysely";
import type { SocialPlatform } from "../../db-types";
import { getDb } from "../../db";
import { can, socialScope, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";
import { lastMonths } from "../../domain/commission-forecast";
import { todayInDubai } from "../../format";
import { socialScopeWhere } from "./common";
import { canViewContent } from "./content";

/**
 * Figures for the Marketing Center, always computed from the stored rows (never typed in).
 * People who see everything get the whole picture; everyone else gets their own numbers.
 */

export const PERIODS = { "30d": 30, "90d": 90, "365d": 365 } as const;
export type Period = keyof typeof PERIODS;

function since(period: Period, now = new Date()) {
  return new Date(now.getTime() - PERIODS[period] * 86_400_000);
}

const n = (v: unknown) => Number(v ?? 0);

/** Platform of a lead source ("manual" has none). */
const SOURCE_PLATFORM = sql<string>`coalesce((select ls.platform::text from lead_sources ls where ls.code = l.source), 'manual')`;

export async function marketingOverview(user: CurrentUser, period: Period, now = new Date()) {
  const from = since(period, now);
  const personal = socialScope(user) !== "all";
  const showContent = canViewContent(user);
  const db = getDb();

  const leadScope = socialScopeWhere(user, "l.assignedUserId");
  const convScope = socialScopeWhere(user, "c.assignedUserId");

  const [leadRow, convRow, postRow, campaignRow, spendRow, byPlatform, byCampaign, monthly] = await Promise.all([
    db
      .selectFrom("marketingLeads as l")
      .select([
        sql<string>`count(*) filter (where l.created_at >= ${from})`.as("leads"),
        sql<string>`count(*) filter (where l.created_at >= ${from} and l.status = 'converted')`.as("converted"),
        sql<string>`count(*) filter (where l.created_at >= ${from} and l.campaign_id is not null)`.as("campaignLeads"),
        sql<string>`count(*) filter (where l.status not in ('converted','lost') and l.next_follow_up_at <= ${now})`.as("followUpsDue"),
      ])
      .where("l.deletedAt", "is", null)
      .where(leadScope)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom("socialConversations as c")
      .select([
        sql<string>`count(*) filter (where c.created_at >= ${from})`.as("newInquiries"),
        sql<string>`count(*) filter (where c.status = 'open')`.as("active"),
        sql<string>`count(*) filter (where c.status = 'open' and c.assigned_user_id is null)`.as("unassigned"),
      ])
      .where("c.deletedAt", "is", null)
      .where(convScope)
      .executeTakeFirstOrThrow(),
    showContent
      ? db
          .selectFrom("marketingPosts")
          .select([
            sql<string>`count(*) filter (where status = 'published' and published_at >= ${from})`.as("published"),
            sql<string>`count(*) filter (where status = 'scheduled')`.as("scheduled"),
          ])
          .where("deletedAt", "is", null)
          .executeTakeFirstOrThrow()
      : Promise.resolve(null),
    showContent
      ? db.selectFrom("marketingCampaigns").select((eb) => eb.fn.countAll<string>().as("active")).where("status", "=", "active").where("deletedAt", "is", null).executeTakeFirstOrThrow()
      : Promise.resolve(null),
    showContent
      ? db
          .selectFrom("campaignAnalytics")
          .select((eb) => [
            eb.fn.coalesce(eb.fn.sum<string>("spend"), sql<string>`0`).as("spend"),
            eb.fn.coalesce(eb.fn.sum<string>("leads"), sql<string>`0`).as("adLeads"),
            sql<boolean | null>`bool_or(is_demo)`.as("isDemo"),
          ])
          .where("day", ">=", from.toISOString().slice(0, 10))
          .executeTakeFirstOrThrow()
      : Promise.resolve(null),
    db
      .selectFrom("marketingLeads as l")
      .select([SOURCE_PLATFORM.as("platform"), (eb) => eb.fn.countAll<string>().as("n")])
      .where("l.deletedAt", "is", null)
      .where("l.createdAt", ">=", from)
      .where(leadScope)
      .groupBy(sql`1`)
      .execute(),
    db
      .selectFrom("marketingLeads as l")
      .leftJoin("marketingCampaigns as c", "c.id", "l.campaignId")
      .select(["c.id", "c.name", (eb) => eb.fn.countAll<string>().as("n")])
      .where("l.deletedAt", "is", null)
      .where("l.createdAt", ">=", from)
      .where(leadScope)
      .groupBy(["c.id", "c.name"])
      .orderBy("n", "desc")
      .limit(8)
      .execute(),
    db
      .selectFrom("marketingLeads as l")
      .select([sql<string>`to_char(l.created_at at time zone 'Asia/Dubai', 'YYYY-MM')`.as("month"), (eb) => eb.fn.countAll<string>().as("n")])
      .where("l.deletedAt", "is", null)
      .where("l.createdAt", ">=", new Date(now.getTime() - 400 * 86_400_000))
      .where(leadScope)
      .groupBy(sql`1`)
      .execute(),
  ]);

  const leads = n(leadRow.leads);
  const spend = spendRow ? n(spendRow.spend) : null;
  // Cost per lead uses the leads the ad platforms report for the same spend (as Ad Analytics does).
  const adLeads = spendRow ? n(spendRow.adLeads) : 0;
  const months = lastMonths(todayInDubai(now), 12);

  return {
    personal,
    showContent,
    metrics: {
      totalLeads: leads,
      newInquiries: n(convRow.newInquiries),
      activeConversations: n(convRow.active),
      unassignedConversations: n(convRow.unassigned),
      publishedPosts: postRow ? n(postRow.published) : null,
      scheduledPosts: postRow ? n(postRow.scheduled) : null,
      activeCampaigns: campaignRow ? n(campaignRow.active) : null,
      adSpend: spend,
      spendIsDemo: Boolean(spendRow?.isDemo),
      costPerLead: spend !== null && adLeads > 0 ? spend / adLeads : null,
      campaignLeads: n(leadRow.campaignLeads),
      conversionRate: leads > 0 ? (n(leadRow.converted) / leads) * 100 : null,
      followUpsDue: n(leadRow.followUpsDue),
    },
    leadsByPlatform: (["instagram", "facebook", "whatsapp", "manual"] as const).map((p) => ({ key: p, value: n(byPlatform.find((r) => r.platform === p)?.n) })),
    leadsByCampaign: byCampaign.map((r) => ({ key: r.id ?? "none", name: r.name, value: n(r.n) })),
    monthlyLeads: months.map((m) => ({ key: m, value: n(monthly.find((r) => r.month === m)?.n) })),
  };
}

/** One row per person who handles social leads or conversations. */
export async function agentPerformance(user: CurrentUser, period: Period, now = new Date()) {
  const from = since(period, now);
  const scope = socialScope(user);
  let q = getDb()
    .selectFrom("users as u")
    .select([
      "u.id",
      "u.fullName",
      "u.role",
      (eb) =>
        eb.selectFrom("marketingLeads as l").select((e) => e.fn.countAll<string>().as("n")).whereRef("l.assignedUserId", "=", "u.id").where("l.deletedAt", "is", null).where("l.createdAt", ">=", from).as("leads"),
      (eb) =>
        eb
          .selectFrom("marketingLeads as l")
          .select((e) => e.fn.countAll<string>().as("n"))
          .whereRef("l.assignedUserId", "=", "u.id")
          .where("l.deletedAt", "is", null)
          .where("l.status", "=", "converted")
          .where("l.convertedAt", ">=", from)
          .as("converted"),
      (eb) =>
        eb.selectFrom("socialConversations as c").select((e) => e.fn.countAll<string>().as("n")).whereRef("c.assignedUserId", "=", "u.id").where("c.status", "=", "open").where("c.deletedAt", "is", null).as("openConversations"),
      (eb) =>
        eb.selectFrom("socialMessages as m").select((e) => e.fn.countAll<string>().as("n")).whereRef("m.sentBy", "=", "u.id").where("m.direction", "=", "outbound").where("m.sentAt", ">=", from).as("replies"),
      (eb) =>
        eb
          .selectFrom("marketingLeads as l")
          .select((e) => e.fn.countAll<string>().as("n"))
          .whereRef("l.assignedUserId", "=", "u.id")
          .where("l.deletedAt", "is", null)
          .where("l.status", "not in", ["converted", "lost"])
          .where("l.nextFollowUpAt", "<=", now)
          .as("overdue"),
    ])
    .where("u.isActive", "=", true)
    .where("u.role", "in", ["agent", "sales_manager", "marketing_agent", "marketing_manager"])
    .orderBy("u.fullName");
  if (scope === "team_unassigned") q = q.where((eb) => eb.or([eb("u.teamId", "=", user.teamId), eb("u.id", "=", user.id)]));
  else if (scope !== "all") q = q.where("u.id", "=", user.id);
  const rows = await q.execute();
  return rows
    .map((r) => ({
      id: r.id,
      fullName: r.fullName,
      role: r.role,
      leads: n(r.leads),
      converted: n(r.converted),
      openConversations: n(r.openConversations),
      replies: n(r.replies),
      overdue: n(r.overdue),
    }))
    .filter((r) => r.leads + r.converted + r.openConversations + r.replies + r.overdue > 0 || r.id === user.id);
}

/** Latest activity across conversations, leads, posts and campaigns the user can reach. */
export async function recentActivity(user: CurrentUser, limit = 12) {
  const showContent = canViewContent(user);
  const rows = await getDb()
    .selectFrom("marketingActivities as a")
    .leftJoin("users as u", "u.id", "a.actorId")
    .leftJoin("marketingLeads as l", (j) => j.onRef("l.id", "=", "a.entityId").on("a.entityType", "=", "lead"))
    .leftJoin("socialConversations as c", (j) => j.onRef("c.id", "=", "a.entityId").on("a.entityType", "=", "conversation"))
    .leftJoin("socialContacts as sc", "sc.id", "c.socialContactId")
    .leftJoin("marketingPosts as p", (j) => j.onRef("p.id", "=", "a.entityId").on("a.entityType", "=", "post"))
    .leftJoin("marketingCampaigns as mc", (j) => j.onRef("mc.id", "=", "a.entityId").on("a.entityType", "=", "campaign"))
    .select([
      "a.id",
      "a.entityType",
      "a.entityId",
      "a.action",
      "a.createdAt",
      "u.fullName as actorName",
      sql<string | null>`coalesce(l.full_name, sc.display_name, p.title, mc.name)`.as("subject"),
      "c.platform",
    ])
    .where("a.entityType", "in", showContent ? ["lead", "conversation", "post", "campaign"] : ["lead", "conversation"])
    .where((eb) =>
      eb.or([
        eb.and([eb("a.entityType", "=", "lead"), socialScopeWhere(user, "l.assignedUserId"), eb("l.id", "is not", null)]),
        eb.and([eb("a.entityType", "=", "conversation"), socialScopeWhere(user, "c.assignedUserId"), eb("c.id", "is not", null)]),
        ...(showContent ? [eb("a.entityType", "in", ["post", "campaign"])] : []),
      ]),
    )
    .orderBy("a.createdAt", "desc")
    .limit(limit)
    .execute();
  return rows;
}

export type AdFilters = { period: Period; platform?: SocialPlatform; campaignId?: string };

/** Ad Analytics. Until the Marketing API is connected every row is demonstration data (is_demo). */
export async function adAnalytics(user: CurrentUser, f: AdFilters, now = new Date()) {
  if (!can(user, "viewMarketingAnalytics")) throw new DomainError("forbidden");
  const from = since(f.period, now).toISOString().slice(0, 10);
  const base = () => {
    let q = getDb().selectFrom("campaignAnalytics as a").innerJoin("marketingCampaigns as c", "c.id", "a.campaignId").where("a.day", ">=", from).where("c.deletedAt", "is", null);
    if (f.platform) q = q.where("a.platform", "=", f.platform);
    if (f.campaignId) q = q.where("a.campaignId", "=", f.campaignId);
    return q;
  };
  const sums = () => [
    sql<string>`coalesce(sum(a.impressions), 0)`.as("impressions"),
    sql<string>`coalesce(sum(a.reach), 0)`.as("reach"),
    sql<string>`coalesce(sum(a.clicks), 0)`.as("clicks"),
    sql<string>`coalesce(sum(a.leads), 0)`.as("leads"),
    sql<string>`coalesce(sum(a.spend), 0)`.as("spend"),
    sql<string>`coalesce(sum(a.deals_won), 0)`.as("dealsWon"),
    sql<string>`coalesce(sum(a.commission), 0)`.as("commission"),
  ];
  const [totals, demo, byCampaign, byPlatform, byMonth] = await Promise.all([
    base().select(sums()).executeTakeFirstOrThrow(),
    base().select(sql<boolean | null>`bool_or(a.is_demo)`.as("isDemo")).executeTakeFirstOrThrow(),
    base().select(["c.id", "c.name", "c.reference", "c.status", ...sums()]).groupBy(["c.id", "c.name", "c.reference", "c.status"]).orderBy("spend", "desc").execute(),
    base().select(["a.platform", ...sums()]).groupBy("a.platform").execute(),
    base()
      .select([sql<string>`to_char(a.day, 'YYYY-MM')`.as("month"), ...sums()])
      .groupBy(sql`1`)
      .orderBy(sql`1`)
      .execute(),
  ]);
  const derive = (r: { impressions: string; reach: string; clicks: string; leads: string; spend: string; dealsWon: string; commission: string }) => {
    const spend = n(r.spend);
    const leads = n(r.leads);
    const clicks = n(r.clicks);
    return {
      impressions: n(r.impressions),
      reach: n(r.reach),
      clicks,
      leads,
      spend,
      dealsWon: n(r.dealsWon),
      commission: n(r.commission),
      costPerLead: leads > 0 ? spend / leads : null,
      conversionRate: clicks > 0 ? (leads / clicks) * 100 : null,
      roas: spend > 0 ? n(r.commission) / spend : null,
    };
  };
  return {
    isDemo: Boolean(demo.isDemo),
    totals: derive(totals),
    byCampaign: byCampaign.map((r) => ({ id: r.id, name: r.name, reference: r.reference, status: r.status, ...derive(r) })),
    byPlatform: byPlatform.map((r) => ({ platform: r.platform, ...derive(r) })),
    byMonth: byMonth.map((r) => ({ month: r.month, ...derive(r) })),
  };
}
