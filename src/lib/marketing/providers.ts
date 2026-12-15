import "server-only";
import { randomUUID } from "node:crypto";
import type { IntegrationProvider, IntegrationStatus, SocialPlatform } from "../db-types";

/**
 * Provider interfaces for the Meta platforms. The Marketing Center talks only to these interfaces;
 * today every one is served by a local mock that makes NO network call. To connect Meta later, write a
 * class that implements the same interface (Instagram Graph, Instagram Messaging, Facebook Graph,
 * Facebook Lead Ads, WhatsApp Cloud, Meta Marketing API) and return it from `providers()` when its
 * credentials are configured. Pages and services do not change.
 *
 * Credentials are read from server environment variables (or a secrets manager) inside the real
 * provider only. They are never stored in the database or sent to the browser.
 */

/** Result of sending one message. `simulated` means nothing left this server. */
export type SendResult =
  | { ok: true; externalMessageId: string; delivery: "simulated" | "sent" }
  | { ok: false; error: string };

export type PublishResult = { ok: true; externalPostId: string; simulated: boolean } | { ok: false; error: string };

export type MessagingProvider = {
  readonly platform: SocialPlatform;
  readonly simulated: boolean;
  sendMessage(input: { externalThreadId: string | null; recipientExternalId: string | null; body: string }): Promise<SendResult>;
};

export type PublishingProvider = {
  readonly platform: Exclude<SocialPlatform, "whatsapp">;
  readonly simulated: boolean;
  publishPost(input: { caption: string; hashtags: string[]; mediaCount: number }): Promise<PublishResult>;
};

export type AdsProvider = {
  readonly simulated: boolean;
  /** Creates the campaign in Ads Manager (paused) and returns its ids. */
  createCampaign(input: { name: string; objective: string; dailyBudget: number }): Promise<{ ok: true; externalCampaignId: string; simulated: boolean } | { ok: false; error: string }>;
};

/** Configuration a real provider needs. Only the variable NAMES live here; values stay in the environment. */
export const PROVIDER_ENV: Record<IntegrationProvider, string[]> = {
  instagram_graph: ["META_APP_ID", "META_APP_SECRET", "INSTAGRAM_BUSINESS_ACCOUNT_ID", "META_PAGE_ACCESS_TOKEN"],
  instagram_messaging: ["META_APP_ID", "META_APP_SECRET", "INSTAGRAM_BUSINESS_ACCOUNT_ID", "META_PAGE_ACCESS_TOKEN", "META_WEBHOOK_VERIFY_TOKEN"],
  facebook_graph: ["META_APP_ID", "META_APP_SECRET", "FACEBOOK_PAGE_ID", "META_PAGE_ACCESS_TOKEN"],
  facebook_lead_ads: ["META_APP_ID", "META_APP_SECRET", "FACEBOOK_PAGE_ID", "META_PAGE_ACCESS_TOKEN", "META_WEBHOOK_VERIFY_TOKEN"],
  whatsapp_cloud: ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_ACCESS_TOKEN", "META_WEBHOOK_VERIFY_TOKEN"],
  meta_marketing: ["META_APP_ID", "META_APP_SECRET", "META_AD_ACCOUNT_ID", "META_MARKETING_ACCESS_TOKEN"],
};

export const PROVIDERS = Object.keys(PROVIDER_ENV) as IntegrationProvider[];

/**
 * What the configuration says, without contacting Meta: nothing set → not connected; some set →
 * pending configuration. "Connected" needs a real connection check, which no provider performs yet,
 * so a fully configured provider is still reported as pending until one is implemented.
 */
export function configurationStatus(provider: IntegrationProvider, env: NodeJS.ProcessEnv = process.env): {
  status: IntegrationStatus;
  missing: string[];
} {
  const names = PROVIDER_ENV[provider];
  const missing = names.filter((n) => !env[n]);
  if (missing.length === names.length) return { status: "not_connected", missing };
  return { status: "pending_configuration", missing };
}

function mockId(prefix: string) {
  return `mock_${prefix}_${randomUUID()}`;
}

class MockMessaging implements MessagingProvider {
  readonly simulated = true;
  constructor(readonly platform: SocialPlatform) {}
  async sendMessage(input: { body: string }): Promise<SendResult> {
    if (!input.body.trim()) return { ok: false, error: "empty_message" };
    return { ok: true, externalMessageId: mockId(`${this.platform}_msg`), delivery: "simulated" };
  }
}

class MockPublishing implements PublishingProvider {
  readonly simulated = true;
  constructor(readonly platform: "instagram" | "facebook") {}
  async publishPost(input: { caption: string; mediaCount: number }): Promise<PublishResult> {
    // Same rules the real platforms apply, so failures look like they will in production.
    if (this.platform === "instagram" && input.mediaCount === 0) return { ok: false, error: "instagram_needs_media" };
    if (this.platform === "facebook" && input.mediaCount === 0 && !input.caption.trim()) return { ok: false, error: "facebook_needs_content" };
    return { ok: true, externalPostId: mockId(`${this.platform}_post`), simulated: true };
  }
}

class MockAds implements AdsProvider {
  readonly simulated = true;
  async createCampaign() {
    return { ok: true as const, externalCampaignId: mockId("campaign"), simulated: true };
  }
}

/** The providers in use. Every one is a mock until a real implementation is added here. */
export function providers() {
  return {
    messaging: (platform: SocialPlatform): MessagingProvider => new MockMessaging(platform),
    publishing: (platform: "instagram" | "facebook"): PublishingProvider => new MockPublishing(platform),
    ads: (): AdsProvider => new MockAds(),
  };
}
