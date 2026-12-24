"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { DomainError } from "@/lib/errors";
import { logActivity, moveActivityToToday } from "@/lib/services/activities";
import { canAccessLead } from "@/lib/services/leads";
import { id, oneOf, optDate, optText } from "@/lib/validation";

/** Quick log from the phone: what happened on a lead, and optionally when to follow up next (a task at 10:00). */
export const quickLogAction = formAction(
  {
    permission: "manageLeads",
    schema: z.object({
      leadId: id(),
      type: oneOf(["call", "whatsapp", "meeting", "note"] as const),
      body: optText(),
      followUpOn: optDate(),
      followUpSubject: optText(),
    }),
  },
  async (input, user) => {
    if (!(await canAccessLead(user, input.leadId, "write"))) throw new DomainError("forbidden");
    await logActivity(user, { leadId: input.leadId, type: input.type, body: input.body });
    if (input.followUpOn) {
      await logActivity(user, { leadId: input.leadId, type: "task", subject: input.followUpSubject, dueAt: `${input.followUpOn}T10:00` });
    }
  },
);

/** "Move to today" on an overdue task: due at the next full hour. */
export const moveToTodayAction = formAction({ schema: z.object({ activityId: id() }) }, async (input, user) => {
  await moveActivityToToday(user, input.activityId);
});
