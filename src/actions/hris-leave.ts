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
});

export const updateRecordedLeaveAction = hrFormAction(
  { schema: leaveRequestSchema.and(z.object({ id: z.uuid() })), permission: "editAttendance" },
  async ({ id, ...input }, viewer) => {
    await updateRecordedLeave(viewer, id, input);
  },
);

export const deleteLeaveAction = hrFormAction({ schema: z.object({ id: z.uuid() }), permission: "editAttendance" }, async ({ id }, viewer) => {
  await deleteLeave(viewer, id);
  redirect("/approvals?status=all");
});

/** Days taken before the HRIS, for each paid leave type at once (blank leaves a type as it is). */
export const setOpeningAction = hrFormAction(
  {
    schema: z.object({
      employeeId: z.uuid(),
      year: z.coerce.number().int().min(2020).max(2100),
      typeCode: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.string()).max(20)),
      used: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.string()).max(20)),
    }),
    permission: "editAttendance",
  },
  async ({ employeeId, year, typeCode, used }, viewer) => {
    for (const [i, code] of typeCode.entries()) {
      if (!used[i]?.trim()) continue;
      await setOpeningUsed(viewer, openingSchema.parse({ employeeId, year, typeCode: code, used: used[i].trim() }));
    }
  },
);
