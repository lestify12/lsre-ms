"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { isLocale } from "@/i18n/config";
import { getMessages } from "@/i18n/messages";
import {
  applyCallSuggestion,
  createPairingCode,
  createUnlockCode,
  deleteCall,
  findCallDetails,
  renameDevice,
  revokeDevice,
  summarizeCallNow,
  translateCall,
} from "@/lib/services/calls";
import { id, optText } from "@/lib/validation";

const messages = (locale?: string) => getMessages(isLocale(locale) ? locale : "en").calls;

export const createPairingCodeAction = formAction(
  { permission: "manageSettings", schema: z.object({ locale: optText(), userId: id() }) },
  async (input, user) => {
    const { code } = await createPairingCode(user, input.userId);
    return { status: "success", message: messages(input.locale).codeMessage.replace("{code}", code) };
  },
);

export const createUnlockCodeAction = formAction(
  { permission: "manageSettings", schema: z.object({ locale: optText(), deviceId: id() }) },
  async (input, user) => {
    const { code } = await createUnlockCode(user, input.deviceId);
    return { status: "success", message: messages(input.locale).unlockMessage.replace("{code}", code) };
  },
);

export const revokeDeviceAction = formAction({ permission: "manageSettings", schema: z.object({ deviceId: id() }) }, async (input, user) => {
  await revokeDevice(user, input.deviceId);
});

export const renameDeviceAction = formAction(
  { permission: "manageSettings", schema: z.object({ deviceId: id(), label: optText() }) },
  async (input, user) => {
    await renameDevice(user, input.deviceId, input.label ?? null);
  },
);

export const deleteCallAction = formAction({ permission: "manageSettings", schema: z.object({ recordingId: id() }) }, async (input, user) => {
  await deleteCall(user, input.recordingId);
});

export const summarizeCallAction = formAction(
  { schema: z.object({ locale: optText(), recordingId: id() }) },
  async (input, user) => {
    const t = messages(input.locale);
    const result = await summarizeCallNow(user, input.recordingId);
    if (result === "done") return { status: "success", message: t.summarized };
    return { status: "error", code: result === "failed" ? "summary_failed" : "summary_unavailable" };
  },
);

export const translateCallAction = formAction({ schema: z.object({ recordingId: id() }) }, async (input, user) => {
  if ((await translateCall(user, input.recordingId)) === "failed") return { status: "error", code: "summary_failed" };
});

export const applyCallSuggestionAction = formAction(
  { schema: z.object({ recordingId: id(), key: z.string().trim().min(3).max(200) }) },
  async (input, user) => {
    await applyCallSuggestion(user, input.recordingId, input.key);
  },
);

export const findCallDetailsAction = formAction({ schema: z.object({ recordingId: id() }) }, async (input, user) => {
  if ((await findCallDetails(user, input.recordingId)) === "failed") return { status: "error", code: "summary_failed" };
});
