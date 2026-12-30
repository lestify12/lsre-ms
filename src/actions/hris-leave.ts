"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { hrFormAction } from "@/lib/hris/actions";
import {
  DECISIONS,
  cancelLeave,
  decideLeave,
  deleteLeave,
  leaveRequestSchema,
  openingSchema,
  recordLeave,
  recordLeaveSchema,
  setOpeningUsed,
  submitLeave,
  updateRecordedLeave,
} from "@/lib/services/hris-leave";

export const submitLeaveAction = hrFormAction({ schema: leaveRequestSchema }, async (input, viewer) => {
  await submitLeave(viewer, input);
  return { status: "success", message: "Sent to HR. You'll see their decision here." };
});

export const cancelLeaveAction = hrFormAction({ schema: z.object({ id: z.uuid() }) }, async ({ id }, viewer) => {
  await cancelLeave(viewer, id);
});

export const decideLeaveAction = hrFormAction(
  {
    schema: z.object({
      id: z.uuid(),
      decision: z.enum(DECISIONS),
      note: z
        .string()
        .trim()
        .max(500)
        .optional()
        .transform((v) => v || null),
    }),
    permission: "approveLeave",
  },
  async ({ id, decision, note }, viewer) => {
    await decideLeave(viewer, id, decision, note);
  },
);

export const recordLeaveAction = hrFormAction({ schema: recordLeaveSchema, permission: "editAttendance" }, async (input, viewer) => {
  await recordLeave(viewer, input);
  return { status: "success", message: "Leave recorded as approved." };
});

export const updateRecordedLeaveAction = hrFormAction(
  { schema: leaveRequestSchema.and(z.object({ id: z.uuid() })), permission: "editAttendance" },
  async ({ id, ...input }, viewer) => {
    await updateRecordedLeave(viewer, id, input);
    return { status: "success", message: "Saved." };
  },
);

export const deleteLeaveAction = hrFormAction({ schema: z.object({ id: z.uuid() }), permission: "editAttendance" }, async ({ id }, viewer) => {
  await deleteLeave(viewer, id);
  redirect("/approvals?status=all");
});

export const setOpeningAction = hrFormAction({ schema: openingSchema, permission: "editAttendance" }, async (input, viewer) => {
  await setOpeningUsed(viewer, input);
  return { status: "success", message: "Saved." };
});
