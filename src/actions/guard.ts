"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { markReviewed } from "@/lib/services/guard";
import { saveLocationSettings } from "@/lib/services/location";
import { checkbox, list, oneOf } from "@/lib/validation";

const time = () => z.string().regex(/^\d{2}:\d{2}$/, { error: "invalid" });
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Admins: turn phone location on or off, and set the working hours and days it is kept for. */
export const saveLocationSettingsAction = formAction(
  { schema: z.object({ enabled: checkbox(), start: time(), end: time(), days: list(z.coerce.number().int().min(1).max(7)) }) },
  async (input, user) => {
    await saveLocationSettings(user, {
      enabled: input.enabled,
      startMinute: minutes(input.start),
      endMinute: input.end === "00:00" ? 1440 : minutes(input.end),
      days: input.days,
    });
  },
);

export const markReviewedAction = formAction(
  { schema: z.object({ source: oneOf(["call", "sms", "whatsapp", "viewing", "location"] as const), id: z.string().min(1).max(100) }) },
  async (input, user) => {
    await markReviewed(user, input.source, input.id);
  },
);
