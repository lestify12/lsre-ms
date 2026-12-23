"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { isLocale } from "@/i18n/config";
import { getMessages } from "@/i18n/messages";
import { createPairingCode, revokeDevice } from "@/lib/services/calls";
import { id, optText } from "@/lib/validation";

export const createPairingCodeAction = formAction({ schema: z.object({ locale: optText() }) }, async (input, user) => {
  const { code } = await createPairingCode(user);
  const m = getMessages(isLocale(input.locale) ? input.locale : "en");
  return { status: "success", message: m.calls.codeMessage.replace("{code}", code) };
});

export const revokeDeviceAction = formAction({ schema: z.object({ deviceId: id() }) }, async (input, user) => {
  await revokeDevice(user, input.deviceId);
});
