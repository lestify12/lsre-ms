"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { formAction } from "@/lib/actions";
import { requireActionUser } from "@/lib/auth/session";
import type { NotificationKind } from "@/lib/db-types";
import {
  markRead,
  NOTIFICATION_KINDS,
  removePushSubscription,
  saveNotificationSettings,
  savePushSubscription,
} from "@/lib/notifications";
import { checkbox, oneOf, optId } from "@/lib/validation";

export const markReadAction = formAction({ schema: z.object({ notificationId: optId() }) }, async (input, user) => {
  await markRead(user.id, input.notificationId ?? null);
});

const settingsShape: Record<string, z.ZodType> = { locale: oneOf(["en", "ar"] as const) };
for (const k of NOTIFICATION_KINDS) {
  settingsShape[`email_${k}`] = checkbox();
  settingsShape[`push_${k}`] = checkbox();
}
const settingsSchema = z.object(settingsShape);

export const saveNotificationSettingsAction = formAction({ schema: settingsSchema }, async (input, user) => {
  await saveNotificationSettings(user.id, {
    locale: input.locale as "en" | "ar",
    kinds: NOTIFICATION_KINDS.map((kind: NotificationKind) => ({
      kind,
      email: Boolean(input[`email_${kind}`]),
      push: Boolean(input[`push_${kind}`]),
    })),
  });
});

const subscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

/** Called by the browser after the person allows notifications on this device. */
export async function subscribePushAction(subscription: unknown): Promise<{ ok: boolean }> {
  const user = await requireActionUser();
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success) return { ok: false };
  await savePushSubscription(user.id, parsed.data, (await headers()).get("user-agent"));
  return { ok: true };
}

export async function unsubscribePushAction(endpoint: unknown): Promise<{ ok: boolean }> {
  const user = await requireActionUser();
  if (typeof endpoint !== "string" || endpoint.length > 1000) return { ok: false };
  await removePushSubscription(user.id, endpoint);
  return { ok: true };
}
