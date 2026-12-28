import "server-only";
import { sql } from "kysely";
import { z } from "zod";
import { audit, getDb } from "../db";
import type { CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { canHear, type CallDevice } from "./calls";

/**
 * Location + Guard: the LSRE Calls app on company phones reports where the phone is, every 15 minutes, during
 * working hours only and only once an admin has turned it on. The CRM drops any point outside working hours, so the
 * phone's position in the evening or on days off is never kept.
 *
 * Used for: where agents are now (a map), each agent's day (stops), and Guard checks: viewings with no visit near
 * the property, and positions from fake-location apps. Points are deleted after KEEP_DAYS. The same people can see
 * them as can hear calls: the agent, sales managers of the agent's team, management and admins.
 */

export const KEEP_DAYS = 90;
/** A viewing counts as visited when the phone was this close to the property. */
export const VISIT_RADIUS_M = 300;
/** A viewing is checked against points from a little before its time to well after. */
const BEFORE_MS = 45 * 60_000;
const AFTER_MS = 90 * 60_000;
/** Points this close together over this long make a stop. */
const STOP_RADIUS_M = 150;
const STOP_MIN_MS = 10 * 60_000;

// ---- Settings -----------------------------------------------------------------------------------------------

export type LocationSettings = { enabled: boolean; startMinute: number; endMinute: number; days: number[] };

export async function locationSettings(): Promise<LocationSettings> {
  const row = await getDb().selectFrom("locationSettings").select(["enabled", "startMinute", "endMinute", "days"]).where("id", "=", 1).executeTakeFirst();
  return row ?? { enabled: false, startMinute: 540, endMinute: 1140, days: [1, 2, 3, 4, 5, 6] };
}

export const locationSettingsSchema = z
  .object({
    enabled: z.boolean(),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  })
  .refine((s) => s.endMinute > s.startMinute, { path: ["end"] });

export async function saveLocationSettings(user: CurrentUser, input: LocationSettings) {
  if (user.role !== "admin") throw new DomainError("forbidden");
  const s = locationSettingsSchema.parse(input);
  const days = [...new Set(s.days)].sort();
  const values = { enabled: s.enabled, startMinute: s.startMinute, endMinute: s.endMinute, days, updatedBy: user.id, updatedAt: new Date() };
  await getDb()
    .insertInto("locationSettings")
    .values({ id: 1, ...values })
    .onConflict((oc) => oc.column("id").doUpdateSet(values))
    .execute();
  await audit(getDb(), user, "update", "location_settings", null, { new: { enabled: s.enabled, startMinute: s.startMinute, endMinute: s.endMinute, days } });
}

/** Dubai weekday (1 Monday ... 7 Sunday) and minutes after midnight. */
export function dubaiClock(d: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1;
  return { weekday, minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function inWorkHours(s: LocationSettings, d: Date) {
  const { weekday, minute } = dubaiClock(d);
  return s.enabled && s.days.includes(weekday) && minute >= s.startMinute && minute < s.endMinute;
}

// ---- From the phone -----------------------------------------------------------------------------------------

export const locationUploadSchema = z.object({
  points: z
    .array(
      z.object({
        at: z.iso.datetime({ offset: true }),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        accuracy: z.number().min(0).max(100_000).optional(),
        mock: z.boolean().optional(),
      }),
    )
    .max(200),
});

/** Stores the phone's points that fall in working hours (when location is on); drops the rest. */
export async function receiveLocations(device: CallDevice, upload: z.infer<typeof locationUploadSchema>) {
  const settings = await locationSettings();
  const now = Date.now();
  const keep = upload.points.filter((p) => {
    const at = new Date(p.at);
    return at.getTime() <= now + 5 * 60_000 && at.getTime() >= now - 2 * 86_400_000 && inWorkHours(settings, at);
  });
  if (keep.length > 0) {
    await getDb()
      .insertInto("agentLocations")
      .values(keep.map((p) => ({ userId: device.userId, deviceId: device.id, at: new Date(p.at), lat: p.lat, lng: p.lng, accuracyM: p.accuracy ?? null, mock: p.mock ?? false })))
      .onConflict((oc) => oc.columns(["deviceId", "at"]).doNothing())
      .execute();
  }
  return { stored: keep.length, dropped: upload.points.length - keep.length };
}

export type LocationAccess = "on" | "off" | "background_off";
export async function reportLocationAccess(device: CallDevice, access: LocationAccess) {
  await getDb().updateTable("callDevices").set({ locationAccess: access }).where("id", "=", device.id).execute();
}

/** What the app needs to know: whether to report, and when. */
export async function locationSchedule() {
  const s = await locationSettings();
  return { enabled: s.enabled, startMinute: s.startMinute, endMinute: s.endMinute, days: s.days };
}

// ---- Reading ------------------------------------------------------------------------------------------------

/** Metres between two points. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/** The agents whose location this user may see. */
export async function visibleAgents(user: CurrentUser) {
  const rows = await getDb()
    .selectFrom("users")
    .select(["id", "fullName", "teamId"])
    .where("isActive", "=", true)
    .where("role", "in", ["agent", "sales_manager"])
    .orderBy("fullName")
    .execute();
  return rows.filter((u) => canHear(user, u.id, u.teamId));
}

export type AgentNow = {
  userId: string;
  name: string;
  lat: number | null;
  lng: number | null;
  at: string | null;
  mock: boolean;
  access: string | null;
};

/** Each visible agent's latest position today (Dubai day), with what their phone says about location. */
export async function latestPositions(user: CurrentUser, day: string): Promise<AgentNow[]> {
  const agents = await visibleAgents(user);
  if (agents.length === 0) return [];
  const ids = agents.map((a) => a.id);
  const [points, devices] = await Promise.all([
    getDb()
      .selectFrom("agentLocations")
      .select(["userId", "lat", "lng", "at", "mock"])
      .distinctOn("userId")
      .where("userId", "in", ids)
      .where(sql<string>`(at at time zone 'Asia/Dubai')::date::text`, "=", day)
      .orderBy("userId")
      .orderBy("at", "desc")
      .execute(),
    getDb()
      .selectFrom("callDevices")
      .select(["userId", "locationAccess"])
      .where("userId", "in", ids)
      .where("revokedAt", "is", null)
      .orderBy("lastSeenAt", "desc")
      .execute(),
  ]);
  return agents.map((a) => {
    const p = points.find((x) => x.userId === a.id);
    return {
      userId: a.id,
      name: a.fullName,
      lat: p?.lat ?? null,
      lng: p?.lng ?? null,
      at: p ? new Date(p.at).toISOString() : null,
      mock: p?.mock ?? false,
      access: devices.find((d) => d.userId === a.id)?.locationAccess ?? null,
    };
  });
}

export type Point = { lat: number; lng: number; at: string; mock: boolean; accuracyM: number | null };
export type Stop = { lat: number; lng: number; from: string; to: string };

/** Groups a day's points into stops: places the phone stayed at for 10 minutes or more. */
export function stopsFrom(points: Point[]): Stop[] {
  const stops: Stop[] = [];
  let group: Point[] = [];
  const close = () => {
    if (group.length > 1 && new Date(group.at(-1)!.at).getTime() - new Date(group[0].at).getTime() >= STOP_MIN_MS) {
      stops.push({
        lat: group.reduce((s, p) => s + p.lat, 0) / group.length,
        lng: group.reduce((s, p) => s + p.lng, 0) / group.length,
        from: group[0].at,
        to: group.at(-1)!.at,
      });
    }
  };
  for (const p of points) {
    if (group.length > 0 && distanceM(group[0], p) > STOP_RADIUS_M) {
      close();
      group = [];
    }
    group.push(p);
  }
  close();
  return stops;
}

/** One agent's points on a Dubai day, for someone allowed to see them; null otherwise. */
export async function agentDay(user: CurrentUser, agentId: string, day: string): Promise<{ points: Point[]; stops: Stop[] } | null> {
  const agent = (await visibleAgents(user)).find((a) => a.id === agentId);
  if (!agent) return null;
  const rows = await getDb()
    .selectFrom("agentLocations")
    .select(["lat", "lng", "at", "mock", "accuracyM"])
    .where("userId", "=", agentId)
    .where(sql<string>`(at at time zone 'Asia/Dubai')::date::text`, "=", day)
    .orderBy("at")
    .execute();
  const points = rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
  return { points, stops: stopsFrom(points) };
}

export type ViewingStatus = "visited" | "not_visited" | "no_location" | "no_pin" | "upcoming";
export type ViewingCheck = {
  activityId: string;
  agentId: string;
  agentName: string;
  at: string;
  listingId: string | null;
  listingRef: string | null;
  leadId: string | null;
  clientName: string | null;
  status: ViewingStatus;
  /** How close the phone came, when it was near the time. */
  nearestM: number | null;
};

/** Viewings in a time range checked against the agent's phone location. */
export async function viewingChecks(user: CurrentUser, from: Date, to: Date, agentId?: string): Promise<ViewingCheck[]> {
  const agents = await visibleAgents(user);
  const ids = agents.map((a) => a.id).filter((id) => !agentId || id === agentId);
  if (ids.length === 0) return [];
  const db = getDb();
  const viewings = await db
    .selectFrom("activities")
    .innerJoin("users", "users.id", "activities.userId")
    .leftJoin("listings", "listings.id", "activities.listingId")
    .leftJoin("leads", "leads.id", "activities.leadId")
    .leftJoin("contacts", "contacts.id", "leads.contactId")
    .select([
      "activities.id",
      "activities.userId",
      "activities.dueAt",
      "activities.completedAt",
      "activities.createdAt",
      "activities.listingId",
      "activities.leadId",
      "users.fullName as agentName",
      "listings.reference",
      "listings.latitude",
      "listings.longitude",
      "contacts.fullName as clientName",
    ])
    .where("activities.type", "=", "viewing")
    .where("activities.userId", "in", ids)
    .where(sql<Date>`coalesce(activities.due_at, activities.completed_at, activities.created_at)`, ">=", from)
    .where(sql<Date>`coalesce(activities.due_at, activities.completed_at, activities.created_at)`, "<", to)
    .orderBy(sql`coalesce(activities.due_at, activities.completed_at, activities.created_at)`, "desc")
    .limit(300)
    .execute();
  if (viewings.length === 0) return [];
  const points = await db
    .selectFrom("agentLocations")
    .select(["userId", "lat", "lng", "at"])
    .where("userId", "in", [...new Set(viewings.map((v) => v.userId))])
    // A position from a fake-location app never counts as a visit.
    .where("mock", "=", false)
    .where("at", ">=", new Date(from.getTime() - BEFORE_MS))
    .where("at", "<", new Date(to.getTime() + AFTER_MS))
    .execute();
  const now = Date.now();
  return viewings.map((v) => {
    const at = new Date(v.dueAt ?? v.completedAt ?? v.createdAt);
    const near = points.filter((p) => {
      const t = new Date(p.at).getTime();
      return p.userId === v.userId && t >= at.getTime() - BEFORE_MS && t <= at.getTime() + AFTER_MS;
    });
    const pin = v.latitude !== null && v.longitude !== null ? { lat: v.latitude, lng: v.longitude } : null;
    const nearest = pin && near.length > 0 ? Math.round(Math.min(...near.map((p) => distanceM(pin, p)))) : null;
    const status: ViewingStatus = !pin
      ? "no_pin"
      : nearest !== null && nearest <= VISIT_RADIUS_M
        ? "visited"
        : at.getTime() + AFTER_MS > now
          ? "upcoming"
          : near.length === 0
            ? "no_location"
            : "not_visited";
    return {
      activityId: v.id,
      agentId: v.userId,
      agentName: v.agentName,
      at: at.toISOString(),
      listingId: v.listingId,
      listingRef: v.reference,
      leadId: v.leadId,
      clientName: v.clientName,
      status,
      nearestM: nearest,
    };
  });
}

/** Days on which an agent's phone reported positions from a fake-location app. */
export async function mockLocationDays(user: CurrentUser, from: Date) {
  const ids = (await visibleAgents(user)).map((a) => a.id);
  if (ids.length === 0) return [];
  return getDb()
    .selectFrom("agentLocations")
    .innerJoin("users", "users.id", "agentLocations.userId")
    .select([
      "agentLocations.userId",
      "users.fullName as agentName",
      sql<string>`(agent_locations.at at time zone 'Asia/Dubai')::date::text`.as("day"),
      sql<number>`count(*)::int`.as("points"),
    ])
    .where("agentLocations.userId", "in", ids)
    .where("agentLocations.mock", "=", true)
    .where("agentLocations.at", ">=", from)
    .groupBy(["agentLocations.userId", "users.fullName", sql`(agent_locations.at at time zone 'Asia/Dubai')::date`])
    .orderBy("day", "desc")
    .execute();
}

/** Daily: points older than KEEP_DAYS. */
export async function purgeOldLocations(): Promise<number> {
  const r = await getDb()
    .deleteFrom("agentLocations")
    .where("at", "<", new Date(Date.now() - KEEP_DAYS * 86_400_000))
    .executeTakeFirst();
  return Number(r.numDeletedRows);
}
