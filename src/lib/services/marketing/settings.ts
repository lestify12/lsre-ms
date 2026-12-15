import "server-only";
import { sql } from "kysely";
import type { IntegrationProvider, SocialPlatform } from "../../db-types";
import { audit, getDb, withActor } from "../../db";
import { can, type CurrentUser } from "../../auth/permissions";
import { DomainError } from "../../errors";
import { configurationStatus, PROVIDER_ENV } from "../../marketing/providers";
import { logActivity } from "./common";

/**
 * Marketing settings: integration placeholders, who answers which platform, and approval rules.
 * Integration status comes only from configuration and connection checks; nothing here marks an
 * account "connected" without a real check (none exists yet).
 */

function assertAdmin(user: CurrentUser) {
  if (!can(user, "manageMarketingSettings")) throw new DomainError("forbidden");
}

export async function integrationList(user: CurrentUser) {
  assertAdmin(user);
  const rows = await getDb().selectFrom("socialAccounts").selectAll().orderBy("provider").execute();
  return rows.map((r) => {
    const config = configurationStatus(r.provider);
    return {
      ...r,
      // Stored "connected" only counts if a check set it; with no real provider the configuration decides.
      effectiveStatus: r.status === "connected" || r.status === "connection_error" ? r.status : config.status,
      missing: config.missing,
      required: PROVIDER_ENV[r.provider],
    };
  });
}

/** Re-reads the configuration for one integration and records the result. Makes no network call. */
export async function checkIntegration(user: CurrentUser, provider: IntegrationProvider) {
  assertAdmin(user);
  await withActor(user, async (trx) => {
    const row = await trx.selectFrom("socialAccounts").select(["id", "status"]).where("provider", "=", provider).executeTakeFirst();
    if (!row) throw new DomainError("not_found");
    const config = configurationStatus(provider);
    const detail = config.status === "not_connected" ? "no_configuration" : config.missing.length > 0 ? "missing_settings" : "provider_not_implemented";
    await trx
      .updateTable("socialAccounts")
      .set({ status: config.status, statusDetail: detail, lastCheckedAt: sql`now()`, updatedBy: user.id })
      .where("id", "=", row.id)
      .execute();
    await logActivity(trx, user, "integration", row.id, "checked", { provider, status: config.status, detail });
  });
}

export async function updateIntegrationLabel(user: CurrentUser, provider: IntegrationProvider, displayName: string | undefined) {
  assertAdmin(user);
  await withActor(user, async (trx) => {
    const row = await trx.selectFrom("socialAccounts").select(["id", "displayName"]).where("provider", "=", provider).executeTakeFirst();
    if (!row) throw new DomainError("not_found");
    await trx.updateTable("socialAccounts").set({ displayName: displayName?.trim() || null, updatedBy: user.id }).where("id", "=", row.id).execute();
    await audit(trx, user, "update", "social_account", row.id, { old: { displayName: row.displayName }, new: { displayName } });
  });
}

export async function saveMarketingSettings(user: CurrentUser, input: { managersApprovePosts: boolean; autoAssignConversations: boolean }) {
  assertAdmin(user);
  await withActor(user, async (trx) => {
    const old = await trx.selectFrom("marketingSettings").selectAll().where("id", "=", 1).executeTakeFirstOrThrow();
    await trx.updateTable("marketingSettings").set({ ...input, updatedBy: user.id }).where("id", "=", 1).execute();
    await audit(trx, user, "update", "marketing_settings", null, { old: { managersApprovePosts: old.managersApprovePosts, autoAssignConversations: old.autoAssignConversations }, new: input });
  });
}

export async function agentAssignmentList() {
  return getDb()
    .selectFrom("agentAssignments as aa")
    .innerJoin("users as u", "u.id", "aa.userId")
    .select(["aa.id", "aa.platform", "aa.isActive", "aa.lastAssignedAt", "u.fullName", "u.role", "u.isActive as userActive"])
    .orderBy("aa.platform")
    .orderBy("u.fullName")
    .execute();
}

export async function addAgentAssignment(user: CurrentUser, input: { userId: string; platform: SocialPlatform }) {
  assertAdmin(user);
  await withActor(user, async (trx) => {
    const target = await trx
      .selectFrom("users")
      .select("id")
      .where("id", "=", input.userId)
      .where("isActive", "=", true)
      .where("role", "in", ["agent", "sales_manager", "marketing_agent", "marketing_manager"])
      .executeTakeFirst();
    if (!target) throw new DomainError("invalid_reference");
    await trx
      .insertInto("agentAssignments")
      .values({ userId: input.userId, platform: input.platform, createdBy: user.id })
      .onConflict((oc) => oc.columns(["userId", "platform"]).doUpdateSet({ isActive: true, updatedBy: user.id }))
      .execute();
    await audit(trx, user, "insert", "agent_assignment", null, { new: input });
  });
}

export async function setAgentAssignmentActive(user: CurrentUser, id: string, active: boolean) {
  assertAdmin(user);
  await withActor(user, async (trx) => {
    const res = await trx.updateTable("agentAssignments").set({ isActive: active, updatedBy: user.id }).where("id", "=", id).executeTakeFirst();
    if (Number(res.numUpdatedRows) === 0) throw new DomainError("not_found");
    await audit(trx, user, "update", "agent_assignment", id, { new: { isActive: active } });
  });
}

export async function removeAgentAssignment(user: CurrentUser, id: string) {
  assertAdmin(user);
  await withActor(user, async (trx) => {
    const res = await trx.deleteFrom("agentAssignments").where("id", "=", id).executeTakeFirst();
    if (Number(res.numDeletedRows) === 0) throw new DomainError("not_found");
    await audit(trx, user, "delete", "agent_assignment", id);
  });
}
