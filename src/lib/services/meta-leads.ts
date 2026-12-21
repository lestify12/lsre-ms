import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "kysely";
import type { LeadType } from "../db-types";
import { audit, getDb } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { openSecret, sealSecret } from "../push-keys";
import { intakeLead } from "./lead-intake";

/**
 * Meta (Facebook / Instagram) Lead Ads, set up on screen by an admin (Admin → Meta lead ads):
 * 1. the admin pastes the company Meta app's App ID and App secret;
 * 2. "Connect with Facebook" asks Meta for the Pages the admin manages and their lead forms;
 * 3. each connected Page is subscribed to "leadgen", so Meta calls /api/meta/webhook for every new lead;
 * 4. the webhook reads the lead from Meta and creates a CRM lead (source Meta ads) through the same intake as
 *    other sources: contact matched on phone or email, a repeat of the same Meta lead is ignored, and routing
 *    goes to the form's team in turn, or the lead pool.
 * Tokens and the App secret are stored encrypted with a key derived from AUTH_SECRET, never shown again.
 */

const PURPOSE = "meta-v1";
const VERSION = "v21.0";
const graphBase = () => (process.env.META_GRAPH_URL ?? `https://graph.facebook.com/${VERSION}`).replace(/\/$/, "");
const dialogBase = () => process.env.META_DIALOG_URL ?? `https://www.facebook.com/${VERSION}/dialog/oauth`;

/** What the connection asks the admin to allow: list Pages, subscribe them, read lead forms, answer Messenger and Instagram DMs. */
export const META_SCOPES = [
  "pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_manage_ads", "leads_retrieval", "business_management",
  "pages_messaging", "instagram_basic", "instagram_manage_messages",
];

export class MetaApiError extends Error {}

/** Cookie that ties Facebook's answer to the admin who clicked Connect. */
export const META_STATE_COOKIE = "meta_oauth";

function requireAdmin(user: CurrentUser) {
  if (!can(user, "manageSettings")) throw new DomainError("forbidden");
}

export type GraphInit = {
  method?: string;
  params?: Record<string, string>;
  /** Sent as a query parameter (Page and user tokens). */
  token?: string;
  /** Sent as an Authorization header (the WhatsApp system user token). */
  bearer?: string;
  json?: unknown;
  /** A newer Graph API version for this call only (e.g. "v23.0" for WhatsApp pricing analytics). */
  version?: string;
};

/** One call to Meta's Graph API. Throws MetaApiError with Meta's own message when it refuses. */
export async function metaGraph<T>(path: string, init: GraphInit = {}): Promise<T> {
  return graph<T>(path, init);
}

async function graph<T>(path: string, init: GraphInit = {}): Promise<T> {
  const base = init.version && !process.env.META_GRAPH_URL ? `https://graph.facebook.com/${init.version}` : graphBase();
  const url = new URL(`${base}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(init.params ?? {})) url.searchParams.set(k, v);
  const token = init.token ?? init.bearer;
  if (init.token) url.searchParams.set("access_token", init.token);
  if (token) {
    // Proves the call comes from the app's own server (needed when "Require app secret" is on).
    const app = await metaApp();
    if (app) url.searchParams.set("appsecret_proof", createHmac("sha256", app.appSecret).update(token).digest("hex"));
  }
  const headers: Record<string, string> = {};
  if (init.bearer) headers.Authorization = `Bearer ${init.bearer}`;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
      headers,
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new MetaApiError("Meta could not be reached. Try again in a minute.");
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok || body.error) throw new MetaApiError(body.error?.message ?? `Meta answered ${res.status}`);
  return body;
}

// ---- Settings ---------------------------------------------------------------------------------------------

export async function settingsRow() {
  const db = getDb();
  await db
    .insertInto("metaSettings")
    .values({ id: true, verifyToken: randomBytes(18).toString("base64url") })
    .onConflict((oc) => oc.column("id").doNothing())
    .execute();
  return db.selectFrom("metaSettings").selectAll().where("id", "=", true).executeTakeFirstOrThrow();
}

export async function metaApp(): Promise<{ appId: string; appSecret: string } | null> {
  const row = await getDb().selectFrom("metaSettings").select(["appId", "appSecret"]).where("id", "=", true).executeTakeFirst();
  const secret = row?.appSecret ? openSecret(row.appSecret, PURPOSE) : null;
  return row?.appId && secret ? { appId: row.appId, appSecret: secret } : null;
}

export async function metaVerifyToken(): Promise<string> {
  return (await settingsRow()).verifyToken;
}

export async function saveMetaApp(user: CurrentUser, input: { appId: string; appSecret?: string }) {
  requireAdmin(user);
  if (!/^\d{5,25}$/.test(input.appId)) throw new DomainError("invalid_input", "App ID");
  await settingsRow();
  const values: { appId: string; appSecret?: string; updatedAt: Date } = { appId: input.appId, updatedAt: new Date() };
  if (input.appSecret) {
    if (!/^[a-f0-9]{16,64}$/i.test(input.appSecret)) throw new DomainError("invalid_input", "App secret");
    values.appSecret = sealSecret(input.appSecret, PURPOSE);
  }
  await getDb().updateTable("metaSettings").set(values).where("id", "=", true).execute();
  await audit(getDb(), user, "update", "meta_settings", null, { new: { appId: input.appId, appSecret: input.appSecret ? "changed" : "unchanged" } });
}

/** Everything the admin screen shows. */
export async function metaOverview() {
  const db = getDb();
  const s = await settingsRow();
  const [pages, forms, events, counts] = await Promise.all([
    db.selectFrom("metaPages").select(["pageId", "name", "subscribed", "messagesOn", "instagramUsername", "lastError", "connectedAt"]).orderBy("name").execute(),
    db
      .selectFrom("metaForms")
      .leftJoin("teams", "teams.id", "metaForms.teamId")
      .select(["metaForms.formId", "metaForms.pageId", "metaForms.name", "metaForms.status", "metaForms.enabled", "metaForms.leadType", "metaForms.teamId", "teams.name as teamName"])
      .orderBy("metaForms.name")
      .execute(),
    db
      .selectFrom("metaLeadEvents")
      .leftJoin("metaForms", "metaForms.formId", "metaLeadEvents.formId")
      .select(["metaLeadEvents.leadgenId", "metaLeadEvents.status", "metaLeadEvents.leadId", "metaLeadEvents.name", "metaLeadEvents.error", "metaLeadEvents.receivedAt", "metaForms.name as formName"])
      .orderBy("metaLeadEvents.receivedAt", "desc")
      .limit(15)
      .execute(),
    db
      .selectFrom("metaLeadEvents")
      .select((eb) => [
        eb.fn.countAll<string>().as("total"),
        eb.fn.count<string>("leadId").as("created"),
        sql<string>`count(*) filter (where status = 'failed')`.as("failed"),
        eb.fn.max("receivedAt").as("lastAt"),
      ])
      .executeTakeFirstOrThrow(),
  ]);
  return {
    appId: s.appId,
    hasSecret: Boolean(s.appSecret),
    verifyToken: s.verifyToken,
    connectedAs: s.connectedAs,
    pages: pages.map((p) => ({ ...p, forms: forms.filter((f) => f.pageId === p.pageId) })),
    events,
    stats: { total: Number(counts.total), created: Number(counts.created), failed: Number(counts.failed), lastAt: counts.lastAt },
  };
}

// ---- Connect with Facebook --------------------------------------------------------------------------------

export async function metaLoginUrl(redirectUri: string, state: string): Promise<string> {
  const app = await metaApp();
  if (!app) throw new DomainError("invalid_input", "App ID");
  const url = new URL(dialogBase());
  url.searchParams.set("client_id", app.appId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", META_SCOPES.join(","));
  return url.toString();
}

/** After the admin allowed the app on Facebook: keeps their Pages, subscribes each one to leads, loads forms. */
export async function completeMetaLogin(user: CurrentUser, code: string, redirectUri: string): Promise<{ pages: number }> {
  requireAdmin(user);
  const app = await metaApp();
  if (!app) throw new DomainError("invalid_input", "App ID");
  const short = await graph<{ access_token: string }>("oauth/access_token", {
    params: { client_id: app.appId, client_secret: app.appSecret, redirect_uri: redirectUri, code },
  });
  // A long-lived user token gives Page tokens that do not expire.
  const long = await graph<{ access_token: string }>("oauth/access_token", {
    params: { grant_type: "fb_exchange_token", client_id: app.appId, client_secret: app.appSecret, fb_exchange_token: short.access_token },
  });
  const me = await graph<{ name?: string }>("me", { params: { fields: "name" }, token: long.access_token });
  const accounts = await graph<{ data: { id: string; name: string; access_token: string }[] }>("me/accounts", {
    params: { fields: "id,name,access_token", limit: "100" },
    token: long.access_token,
  });
  const db = getDb();
  for (const p of accounts.data ?? []) {
    if (!p.id || !p.access_token) continue;
    const sealed = sealSecret(p.access_token, PURPOSE);
    await db
      .insertInto("metaPages")
      .values({ pageId: p.id, name: p.name ?? p.id, accessToken: sealed })
      .onConflict((oc) => oc.column("pageId").doUpdateSet({ name: p.name ?? p.id, accessToken: sealed, lastError: null }))
      .execute();
    await setPageLeads(user, p.id, true).catch(() => undefined);
  }
  await db.updateTable("metaSettings").set({ connectedBy: user.id, connectedAs: me.name ?? null, updatedAt: new Date() }).where("id", "=", true).execute();
  await audit(db, user, "update", "meta_settings", null, { new: { connected: (accounts.data ?? []).map((p) => p.name) } });
  return { pages: accounts.data?.length ?? 0 };
}

export async function pageToken(pageId: string): Promise<string> {
  const row = await getDb().selectFrom("metaPages").select("accessToken").where("pageId", "=", pageId).executeTakeFirst();
  const token = row ? openSecret(row.accessToken, PURPOSE) : null;
  if (!token) throw new MetaApiError("This Page is not connected. Connect with Facebook again.");
  return token;
}

/** Turns a Page's leads on (Meta starts sending them) or off. Loads its forms when turned on. */
export async function setPageLeads(user: CurrentUser, pageId: string, on: boolean) {
  requireAdmin(user);
  const db = getDb();
  try {
    const token = await pageToken(pageId);
    if (on) {
      // Lead forms and messages; if messaging was not allowed, lead forms alone.
      let messagesOn = true;
      try {
        await graph(`${pageId}/subscribed_apps`, { method: "POST", params: { subscribed_fields: "leadgen,messages" }, token });
      } catch {
        messagesOn = false;
        await graph(`${pageId}/subscribed_apps`, { method: "POST", params: { subscribed_fields: "leadgen" }, token });
      }
      // The Instagram account linked to this Page: its DMs are answered with this Page's token.
      const ig = await graph<{ instagram_business_account?: { id: string; username?: string } }>(pageId, {
        params: { fields: "instagram_business_account{id,username}" },
        token,
      }).catch(() => ({ instagram_business_account: undefined }));
      await db
        .updateTable("metaPages")
        .set({
          subscribed: true,
          messagesOn,
          instagramId: ig.instagram_business_account?.id ?? null,
          instagramUsername: ig.instagram_business_account?.username ?? null,
          lastError: null,
        })
        .where("pageId", "=", pageId)
        .execute();
      await refreshForms(user, pageId);
    } else {
      await graph(`${pageId}/subscribed_apps`, { method: "DELETE", token });
      await db.updateTable("metaPages").set({ subscribed: false, messagesOn: false, lastError: null }).where("pageId", "=", pageId).execute();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "failed";
    await db.updateTable("metaPages").set({ lastError: message.slice(0, 500) }).where("pageId", "=", pageId).execute();
    throw err instanceof MetaApiError ? new DomainError("invalid_input", message) : err;
  }
}

/** Reads the Page's lead forms from Meta; new forms start enabled, existing ones keep their settings. */
export async function refreshForms(user: CurrentUser, pageId: string) {
  requireAdmin(user);
  const token = await pageToken(pageId);
  const forms = await graph<{ data: { id: string; name?: string; status?: string }[] }>(`${pageId}/leadgen_forms`, {
    params: { fields: "id,name,status", limit: "200" },
    token,
  });
  const db = getDb();
  for (const f of forms.data ?? []) {
    await db
      .insertInto("metaForms")
      .values({ formId: f.id, pageId, name: f.name ?? f.id, status: f.status ?? null })
      .onConflict((oc) => oc.column("formId").doUpdateSet({ name: f.name ?? f.id, status: f.status ?? null, updatedAt: new Date() }))
      .execute();
  }
  return forms.data?.length ?? 0;
}

export async function updateMetaForm(user: CurrentUser, formId: string, input: { enabled: boolean; leadType: LeadType; teamId: string | null }) {
  requireAdmin(user);
  const r = await getDb()
    .updateTable("metaForms")
    .set({ enabled: input.enabled, leadType: input.leadType, teamId: input.teamId, updatedAt: new Date() })
    .where("formId", "=", formId)
    .executeTakeFirst();
  if (Number(r.numUpdatedRows) === 0) throw new DomainError("not_found");
}

/** Stops the Page's leads and forgets its token. Leads already in the CRM stay. */
export async function disconnectPage(user: CurrentUser, pageId: string) {
  requireAdmin(user);
  try {
    const token = await pageToken(pageId);
    await graph(`${pageId}/subscribed_apps`, { method: "DELETE", token });
  } catch {
    // Already removed on Facebook's side, or the token no longer works: forget it anyway.
  }
  await getDb().deleteFrom("metaPages").where("pageId", "=", pageId).execute();
  await audit(getDb(), user, "delete", "meta_page", null, { old: { pageId } });
}

// ---- Webhook ----------------------------------------------------------------------------------------------

/** Meta signs each webhook call with the App secret (X-Hub-Signature-256). */
export async function validMetaSignature(raw: string, header: string | null): Promise<boolean> {
  const app = await metaApp();
  if (!app || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", app.appSecret).update(raw, "utf8").digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type LeadgenChange = { leadgen_id?: string; page_id?: string; form_id?: string };

/** Notes each announced lead once (Meta may announce the same lead again). Returns the new ones. */
export async function recordLeadgen(changes: LeadgenChange[]): Promise<string[]> {
  const fresh: string[] = [];
  for (const c of changes) {
    if (!c.leadgen_id || !c.page_id) continue;
    const r = await getDb()
      .insertInto("metaLeadEvents")
      .values({ leadgenId: String(c.leadgen_id), pageId: String(c.page_id), formId: c.form_id ? String(c.form_id) : null })
      .onConflict((oc) => oc.column("leadgenId").doNothing())
      .returning("leadgenId")
      .executeTakeFirst();
    if (r) fresh.push(r.leadgenId);
  }
  return fresh;
}

const pretty = (name: string) => name.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Reads one lead from Meta and puts it into the CRM Leads pipeline. Safe to run again. */
export async function processMetaLead(leadgenId: string): Promise<"created" | "duplicate" | "skipped" | "failed"> {
  const db = getDb();
  const ev = await db.selectFrom("metaLeadEvents").selectAll().where("leadgenId", "=", leadgenId).executeTakeFirst();
  if (!ev) return "failed";
  if (ev.status === "created" || ev.status === "duplicate" || ev.status === "skipped") return ev.status as "created";
  const finish = (status: string, values: { leadId?: string | null; name?: string | null; error?: string | null; formId?: string | null } = {}) =>
    db
      .updateTable("metaLeadEvents")
      .set({ status, ...values, attempts: sql`attempts + 1`, processedAt: new Date() })
      .where("leadgenId", "=", leadgenId)
      .execute();
  try {
    const token = await pageToken(ev.pageId);
    const lead = await graph<{ field_data?: { name: string; values?: string[] }[]; form_id?: string; ad_name?: string; campaign_name?: string; platform?: string }>(
      leadgenId,
      { params: { fields: "field_data,form_id,ad_name,campaign_name,platform,created_time" }, token },
    );
    const formId = lead.form_id ?? ev.formId;
    const form = formId ? await db.selectFrom("metaForms").selectAll().where("formId", "=", formId).executeTakeFirst() : undefined;
    if (form && !form.enabled) {
      await finish("skipped", { formId, error: "Form turned off in the CRM" });
      return "skipped";
    }
    const fields = new Map<string, string>();
    for (const f of lead.field_data ?? []) fields.set(f.name.toLowerCase(), (f.values ?? []).join(", ").trim());
    const take = (...keys: string[]) => {
      for (const k of keys) {
        const v = fields.get(k);
        if (v) {
          fields.delete(k);
          return v;
        }
      }
      return "";
    };
    const first = take("first_name");
    const last = take("last_name");
    const name = (take("full_name", "name") || `${first} ${last}`.trim() || "Meta lead").slice(0, 200);
    const phone = take("phone_number", "phone", "mobile_number").slice(0, 40) || undefined;
    const emailRaw = take("email", "work_email");
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw.slice(0, 200) : undefined;
    if (!phone && !email) {
      await finish("failed", { formId, name, error: "The lead has no phone number or email" });
      return "failed";
    }
    const answers = [...fields].filter(([, v]) => v).map(([k, v]) => `${pretty(k)}: ${v}`);
    const where = [form?.name ? `Form: ${form.name}` : null, lead.campaign_name ? `Campaign: ${lead.campaign_name}` : null, lead.ad_name ? `Ad: ${lead.ad_name}` : null, lead.platform ? `Platform: ${lead.platform === "ig" ? "Instagram" : "Facebook"}` : null].filter(Boolean);
    const message = [...answers, ...where].join("\n").slice(0, 4000) || undefined;
    const directorId = (await settingsRow()).salesDirectorId;
    const result = await db.transaction().execute((trx) =>
      intakeLead(
        trx,
        null,
        { name, phone, email, source: "meta_ads", type: form?.leadType ?? "secondary_buyer", reference: leadgenId, message },
        { teamId: form?.teamId ?? null, mode: "auto", directorId },
      ),
    );
    if (result.status === "duplicate") {
      await finish("duplicate", { formId, name });
      return "duplicate";
    }
    await finish("created", { formId, name, leadId: result.leadId, error: null });
    return "created";
  } catch (err) {
    await finish("failed", { error: (err instanceof Error ? err.message : "failed").slice(0, 500) });
    return "failed";
  }
}

/** Leads Meta announced that could not be read yet: tried again by the frequent job, up to 5 times in 3 days. */
export async function retryMetaLeads(limit = 20): Promise<number> {
  const due = await getDb()
    .selectFrom("metaLeadEvents")
    .select("leadgenId")
    .where("status", "in", ["received", "failed"])
    .where("attempts", "<", 5)
    .where("receivedAt", ">", sql<Date>`now() - interval '3 days'`)
    .orderBy("receivedAt")
    .limit(limit)
    .execute();
  let created = 0;
  for (const e of due) if ((await processMetaLead(e.leadgenId)) === "created") created++;
  return created;
}

export async function retryMetaLead(user: CurrentUser, leadgenId: string) {
  requireAdmin(user);
  await getDb().updateTable("metaLeadEvents").set({ status: "received" }).where("leadgenId", "=", leadgenId).where("status", "=", "failed").execute();
  return processMetaLead(leadgenId);
}
