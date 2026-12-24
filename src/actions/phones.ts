"use server";

import QRCode from "qrcode";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import type { ActionState } from "@/lib/action-state";
import { requireActionUser } from "@/lib/auth/session";
import { toErrorCode } from "@/lib/errors";
import {
  addWebApps,
  createEnrolment,
  PhoneApiError,
  phoneCommand,
  playWebToken,
  savePolicyOptions,
  saveServiceAccount,
} from "@/lib/services/phones";
import { appBaseUrl } from "@/lib/tokens";
import { checkbox, id, optText } from "@/lib/validation";

/** Google's refusal, shown with Google's own words. */
async function google(run: () => Promise<void>): Promise<ActionState | void> {
  try {
    await run();
  } catch (err) {
    if (err instanceof PhoneApiError) return { status: "error", code: "phones_google", detail: err.message.slice(0, 300) };
    throw err;
  }
}

export const saveServiceAccountAction = formAction(
  { permission: "manageSettings", schema: z.object({ json: z.string().trim().min(50).max(10_000) }) },
  async ({ json }, user) => {
    await saveServiceAccount(user, json);
  },
);

export const savePhonePolicyAction = formAction(
  {
    permission: "manageSettings",
    schema: z.object({
      blockScreenshots: checkbox(),
      lockStatusBar: checkbox(),
      allowCamera: checkbox(),
      frpEmail: z.union([z.literal(""), z.email()]).optional(),
      wifiSsid: optText(),
      wifiPassword: optText(),
      clearWifiPassword: checkbox(),
    }),
  },
  async (input, user) =>
    google(() =>
      savePolicyOptions(user, {
        blockScreenshots: input.blockScreenshots,
        lockStatusBar: input.lockStatusBar,
        allowCamera: input.allowCamera,
        frpEmail: input.frpEmail || null,
        wifiSsid: input.wifiSsid?.slice(0, 64) || null,
        wifiPassword: input.wifiPassword?.slice(0, 64),
        clearWifiPassword: input.clearWifiPassword,
      }),
    ),
);

export const addWebAppsAction = formAction({ permission: "manageSettings", schema: z.object({}) }, async (_input, user) => {
  const base = await appBaseUrl();
  const mail = base.replace("://crm.", "://email.");
  return google(() =>
    addWebApps(user, [
      { title: "LSRE CRM", url: `${base}/` },
      ...(mail !== base ? [{ title: "LSRE Mail", url: `${mail}/` }] : []),
    ]),
  );
});

export const phoneCommandAction = formAction(
  { permission: "manageSettings", schema: z.object({ deviceId: z.string().regex(/^[\w-]{1,100}$/), command: z.enum(["lock", "reboot", "wipe"]) }) },
  async ({ deviceId, command }, user) => google(() => phoneCommand(user, deviceId, command)),
);

export type EnrolmentResult = { ok: true; svg: string; expires: string; agentName: string } | { ok: false; error: string; detail?: string };

/** Makes the QR code a factory-reset phone scans to enrol for this agent. */
export async function enrolPhoneAction(agentUserId: string): Promise<EnrolmentResult> {
  try {
    const user = await requireActionUser("manageSettings");
    const parsed = id().safeParse(agentUserId);
    if (!parsed.success) return { ok: false, error: "invalid_input" };
    const e = await createEnrolment(user, parsed.data);
    const svg = await QRCode.toString(e.qr, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
    return { ok: true, svg, expires: e.expires, agentName: e.agentName };
  } catch (err) {
    if (err instanceof PhoneApiError) return { ok: false, error: "phones_google", detail: err.message.slice(0, 300) };
    return { ok: false, error: toErrorCode(err)?.code ?? "unexpected" };
  }
}

/** A token for Google's managed Play page, to upload LSRE Calls as the company's private app. */
export async function playTokenAction(parentFrameUrl: string): Promise<{ ok: true; token: string } | { ok: false; error: string; detail?: string }> {
  try {
    const user = await requireActionUser("manageSettings");
    const base = await appBaseUrl();
    if (!parentFrameUrl.startsWith(`${base}/`)) return { ok: false, error: "invalid_input" };
    return { ok: true, token: await playWebToken(user, parentFrameUrl) };
  } catch (err) {
    if (err instanceof PhoneApiError) return { ok: false, error: "phones_google", detail: err.message.slice(0, 300) };
    return { ok: false, error: toErrorCode(err)?.code ?? "unexpected" };
  }
}
