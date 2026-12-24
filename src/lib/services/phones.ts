import "server-only";
import { createSign } from "node:crypto";
import { audit, getDb } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { DomainError } from "../errors";
import { openSecret, sealSecret } from "../push-keys";
import { buildAgentPolicy, enrolmentQrText, policyOptions, type PhonePolicyOptions } from "../phone-policy";

/**
 * Company phones, managed from the CRM (Admin → Phones) through Google's Android Management API, which is free:
 * 1. the admin pastes the JSON key of a Google Cloud service account (stored encrypted, never shown again);
 * 2. "Sign up with Google" creates the company's Android Enterprise, tied to a Google account the company keeps;
 * 3. the agent policy (kiosk home screen, Settings and installs blocked) is sent to Google on every save;
 * 4. "Enrol a phone" makes a QR code for one agent; a factory-reset phone scans it at its Welcome screen;
 * 5. the phone list, lock, restart and wipe all read from or go to Google directly.
 */

const PURPOSE = "phones-v1";
const SCOPE = "https://www.googleapis.com/auth/androidmanagement";
const POLICY_ID = "lsre-agent";
const apiBase = () => (process.env.ANDROID_MANAGEMENT_URL ?? "https://androidmanagement.googleapis.com/v1").replace(/\/$/, "");
const tokenUrl = () => process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token";

export class PhoneApiError extends Error {}

type ServiceAccount = { client_email: string; private_key: string; project_id: string };

function requireAdmin(user: CurrentUser) {
  if (!can(user, "manageSettings")) throw new DomainError("forbidden");
}

async function settingsRow() {
  const db = getDb();
  await db.insertInto("phoneSettings").values({ id: true }).onConflict((oc) => oc.column("id").doNothing()).execute();
  return db.selectFrom("phoneSettings").selectAll().where("id", "=", true).executeTakeFirstOrThrow();
}

async function serviceAccount(): Promise<ServiceAccount | null> {
  const row = await getDb().selectFrom("phoneSettings").select("serviceAccount").where("id", "=", true).executeTakeFirst();
  const raw = row?.serviceAccount ? openSecret(row.serviceAccount, PURPOSE) : null;
  return raw ? (JSON.parse(raw) as ServiceAccount) : null;
}

let cached: { token: string; until: number; email: string } | null = null;

/** A short-lived Google access token, signed with the service account's key (JWT bearer grant). */
async function accessToken(): Promise<string> {
  const sa = await serviceAccount();
  if (!sa) throw new DomainError("phones_not_set_up");
  if (cached && cached.email === sa.client_email && cached.until > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: sa.client_email, scope: SCOPE, aud: tokenUrl(), iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  const res = await fetch(tokenUrl(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !body.access_token) throw new PhoneApiError(body.error_description ?? body.error ?? `Google sign-in failed (${res.status})`);
  cached = { token: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000, email: sa.client_email };
  return body.access_token;
}

/** One call to the Android Management API. Throws PhoneApiError with Google's own message when it refuses. */
async function api<T>(path: string, init: { method?: string; params?: Record<string, string>; json?: unknown } = {}): Promise<T> {
  const url = new URL(`${apiBase()}/${path}`);
  for (const [k, v] of Object.entries(init.params ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init.method ?? (init.json === undefined ? "GET" : "POST"),
    headers: { authorization: `Bearer ${await accessToken()}`, ...(init.json === undefined ? {} : { "content-type": "application/json" }) },
    body: init.json === undefined ? undefined : JSON.stringify(init.json),
  });
  const text = await res.text();
  const body = text ? (JSON.parse(text) as T & { error?: { message?: string } }) : ({} as T & { error?: { message?: string } });
  if (!res.ok) throw new PhoneApiError(body.error?.message ?? `Android Management API error ${res.status}`);
  return body;
}

/** Saves the Google Cloud service account key the admin pasted (the whole JSON file). */
export async function saveServiceAccount(user: CurrentUser, json: string) {
  requireAdmin(user);
  let sa: Partial<ServiceAccount> & { type?: string };
  try {
    sa = JSON.parse(json) as typeof sa;
  } catch {
    throw new DomainError("invalid_input", "JSON");
  }
  if (sa.type !== "service_account" || !sa.client_email || !sa.private_key?.includes("PRIVATE KEY") || !sa.project_id) {
    throw new DomainError("invalid_input", "service account");
  }
  const clean: ServiceAccount = { client_email: sa.client_email, private_key: sa.private_key, project_id: sa.project_id };
  await settingsRow();
  await getDb()
    .updateTable("phoneSettings")
    .set({ serviceAccount: sealSecret(JSON.stringify(clean), PURPOSE), projectId: clean.project_id, updatedAt: new Date() })
    .where("id", "=", true)
    .execute();
  cached = null;
  await audit(getDb(), user, "update", "phone_settings", null, { new: { projectId: clean.project_id, serviceAccount: clean.client_email } });
}

/** Google's sign-up page where the admin creates the company's Android Enterprise; Google returns to callbackUrl. */
export async function enterpriseSignupUrl(user: CurrentUser, callbackUrl: string): Promise<string> {
  requireAdmin(user);
  const row = await settingsRow();
  if (!row.projectId) throw new DomainError("phones_not_set_up");
  const r = await api<{ name: string; url: string }>("signupUrls", { method: "POST", params: { projectId: row.projectId, callbackUrl } });
  await getDb().updateTable("phoneSettings").set({ signupUrlName: r.name, updatedAt: new Date() }).where("id", "=", true).execute();
  return r.url;
}

/** Finishes sign-up with the token Google sent back, then sends the agent policy. */
export async function completeEnterpriseSignup(user: CurrentUser, enterpriseToken: string) {
  requireAdmin(user);
  const row = await settingsRow();
  if (!row.projectId || !row.signupUrlName) throw new DomainError("phones_not_set_up");
  const e = await api<{ name: string; enterpriseDisplayName?: string }>("enterprises", {
    method: "POST",
    params: { projectId: row.projectId, signupUrlName: row.signupUrlName, enterpriseToken },
    json: { enterpriseDisplayName: "Luxe Signature Real Estate" },
  });
  await getDb()
    .updateTable("phoneSettings")
    .set({ enterpriseName: e.name, enterpriseLabel: e.enterpriseDisplayName ?? null, signupUrlName: null, updatedAt: new Date() })
    .where("id", "=", true)
    .execute();
  await audit(getDb(), user, "insert", "phone_enterprise", null, { new: { enterprise: e.name } });
  await syncPolicy();
}

async function enterprise(): Promise<string> {
  const row = await settingsRow();
  if (!row.enterpriseName) throw new DomainError("phones_not_set_up");
  return row.enterpriseName;
}

/** Sends the agent policy, built from the saved choices, to Google. Phones pick it up within minutes. */
async function syncPolicy() {
  const row = await settingsRow();
  if (!row.enterpriseName) return;
  const options = policyOptions(row.policyOptions);
  const wifiPassword = row.wifiPassword ? openSecret(row.wifiPassword, PURPOSE) : null;
  try {
    await api(`${row.enterpriseName}/policies/${POLICY_ID}`, { method: "PATCH", json: buildAgentPolicy(options, wifiPassword) });
    await getDb().updateTable("phoneSettings").set({ policySyncedAt: new Date(), policyError: null }).where("id", "=", true).execute();
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 500) : "error";
    await getDb().updateTable("phoneSettings").set({ policyError: message }).where("id", "=", true).execute();
    throw err;
  }
}

/** Saves the admin's choices for the agent policy and sends it to the phones. */
export async function savePolicyOptions(
  user: CurrentUser,
  input: Omit<PhonePolicyOptions, "webApps"> & { wifiPassword?: string; clearWifiPassword?: boolean },
) {
  requireAdmin(user);
  const row = await settingsRow();
  const current = policyOptions(row.policyOptions);
  const next: PhonePolicyOptions = { ...current, ...input, webApps: current.webApps };
  const values: { policyOptions: string; updatedAt: Date; wifiPassword?: string | null } = { policyOptions: JSON.stringify(next), updatedAt: new Date() };
  if (input.wifiPassword) values.wifiPassword = sealSecret(input.wifiPassword, PURPOSE);
  else if (input.clearWifiPassword || !input.wifiSsid) values.wifiPassword = null;
  await getDb().updateTable("phoneSettings").set(values).where("id", "=", true).execute();
  await audit(getDb(), user, "update", "phone_policy", null, { new: { ...next, wifiPassword: input.wifiPassword ? "changed" : "unchanged" } });
  await syncPolicy();
}

/** Puts the CRM and webmail on the phones' home screen as apps (Google wraps each site as an app). */
export async function addWebApps(user: CurrentUser, sites: { title: string; url: string }[]) {
  requireAdmin(user);
  const name = await enterprise();
  const made: string[] = [];
  for (const site of sites) {
    const app = await api<{ name: string }>(`${name}/webApps`, { json: { title: site.title, startUrl: site.url, displayMode: "STANDALONE" } });
    // "enterprises/E/webApps/com.google.enterprise.webapp.x…" → the package name is the last part.
    made.push(app.name.split("/").pop()!);
  }
  const row = await settingsRow();
  const current = policyOptions(row.policyOptions);
  const next = { ...current, webApps: [...new Set([...current.webApps, ...made])] };
  await getDb().updateTable("phoneSettings").set({ policyOptions: JSON.stringify(next), updatedAt: new Date() }).where("id", "=", true).execute();
  await audit(getDb(), user, "insert", "phone_web_apps", null, { new: { sites: sites.map((s) => s.url) } });
  await syncPolicy();
}

/** A one-time QR code that enrols the next factory-reset phone for this agent. Valid for 7 days. */
export async function createEnrolment(user: CurrentUser, agentUserId: string): Promise<{ qr: string; expires: string; agentName: string }> {
  requireAdmin(user);
  const agent = await getDb().selectFrom("users").select(["id", "fullName", "isActive"]).where("id", "=", agentUserId).executeTakeFirst();
  if (!agent?.isActive) throw new DomainError("invalid_reference");
  const name = await enterprise();
  const row = await settingsRow();
  const t = await api<{ qrCode: string; expirationTimestamp: string }>(`${name}/enrollmentTokens`, {
    json: {
      policyName: `${name}/policies/${POLICY_ID}`,
      duration: `${7 * 24 * 3600}s`,
      additionalData: agent.id,
      oneTimeOnly: true,
      allowPersonalUsage: "PERSONAL_USAGE_DISALLOWED",
    },
  });
  const options = policyOptions(row.policyOptions);
  const wifiPassword = row.wifiPassword ? openSecret(row.wifiPassword, PURPOSE) : null;
  await audit(getDb(), user, "insert", "phone_enrolment", null, { new: { agent: agent.fullName } });
  return { qr: enrolmentQrText(t.qrCode, options.wifiSsid, wifiPassword), expires: t.expirationTimestamp, agentName: agent.fullName };
}

export type ManagedPhone = {
  id: string;
  name: string;
  agentId: string | null;
  agentName: string | null;
  model: string;
  serial: string | null;
  android: string | null;
  state: string;
  compliant: boolean;
  problems: string[];
  lastSeen: string | null;
  enrolledAt: string | null;
};

type ApiDevice = {
  name: string;
  state?: string;
  appliedState?: string;
  policyCompliant?: boolean;
  nonComplianceDetails?: { settingName?: string; nonComplianceReason?: string; packageName?: string }[];
  hardwareInfo?: { brand?: string; model?: string; serialNumber?: string };
  softwareInfo?: { androidVersion?: string };
  lastStatusReportTime?: string;
  enrollmentTime?: string;
  enrollmentTokenData?: string;
};

/** Every enrolled phone, straight from Google, with the agent it was enrolled for. */
export async function listPhones(): Promise<ManagedPhone[]> {
  const name = await enterprise();
  const devices: ApiDevice[] = [];
  let pageToken: string | undefined;
  do {
    const r = await api<{ devices?: ApiDevice[]; nextPageToken?: string }>(`${name}/devices`, { params: { pageSize: "100", ...(pageToken ? { pageToken } : {}) } });
    devices.push(...(r.devices ?? []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  const ids = [...new Set(devices.map((d) => d.enrollmentTokenData).filter((x): x is string => Boolean(x && /^[0-9a-f-]{36}$/i.test(x))))];
  const users = ids.length ? await getDb().selectFrom("users").select(["id", "fullName"]).where("id", "in", ids).execute() : [];
  return devices
    .filter((d) => d.state !== "DELETED")
    .map((d) => {
      const agent = users.find((u) => u.id === d.enrollmentTokenData);
      return {
        id: d.name.split("/").pop()!,
        name: d.name,
        agentId: agent?.id ?? null,
        agentName: agent?.fullName ?? null,
        model: [d.hardwareInfo?.brand, d.hardwareInfo?.model].filter(Boolean).join(" ") || "Android",
        serial: d.hardwareInfo?.serialNumber ?? null,
        android: d.softwareInfo?.androidVersion ?? null,
        state: d.appliedState ?? d.state ?? "UNKNOWN",
        compliant: d.policyCompliant !== false,
        problems: (d.nonComplianceDetails ?? []).map((p) => [p.packageName ?? p.settingName, p.nonComplianceReason].filter(Boolean).join(": ")).slice(0, 5),
        lastSeen: d.lastStatusReportTime ?? null,
        enrolledAt: d.enrollmentTime ?? null,
      };
    })
    .sort((a, b) => (a.agentName ?? "~").localeCompare(b.agentName ?? "~"));
}

export type PhoneCommand = "lock" | "reboot" | "wipe";

/** Lock the screen, restart, or wipe (factory reset and remove) one phone. */
export async function phoneCommand(user: CurrentUser, deviceId: string, command: PhoneCommand) {
  requireAdmin(user);
  if (!/^[\w-]{1,100}$/.test(deviceId)) throw new DomainError("invalid_input");
  const device = `${await enterprise()}/devices/${deviceId}`;
  if (command === "wipe") await api(device, { method: "DELETE", params: { wipeDataFlags: "WIPE_EXTERNAL_STORAGE" } });
  else await api(`${device}:issueCommand`, { json: { type: command === "lock" ? "LOCK" : "REBOOT" } });
  await audit(getDb(), user, "update", "phone", null, { new: { device: deviceId, command } });
}

/** A short-lived token for Google's managed Play page shown inside Admin → Phones (to upload LSRE Calls privately). */
export async function playWebToken(user: CurrentUser, parentFrameUrl: string): Promise<string> {
  requireAdmin(user);
  const t = await api<{ value: string }>(`${await enterprise()}/webTokens`, {
    json: { parentFrameUrl, enabledFeatures: ["PRIVATE_APPS", "PLAY_SEARCH", "STORE_BUILDER"] },
  });
  return t.value;
}

/** Everything the admin screen shows (no secrets). */
export async function phonesOverview() {
  const row = await settingsRow();
  const options = policyOptions(row.policyOptions);
  return {
    hasServiceAccount: Boolean(row.serviceAccount),
    projectId: row.projectId,
    enterpriseName: row.enterpriseName,
    enterpriseLabel: row.enterpriseLabel,
    options,
    hasWifiPassword: Boolean(row.wifiPassword),
    policySyncedAt: row.policySyncedAt,
    policyError: row.policyError,
  };
}
