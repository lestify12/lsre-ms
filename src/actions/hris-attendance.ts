"use server";

import { z } from "zod";
import { hrFormAction } from "@/lib/hris/actions";
import {
  createDevice,
  deleteAttendanceEdit,
  deviceSchema,
  editSchema,
  ignoreDeviceUser,
  linkDeviceUser,
  revokeDevice,
  saveAttendanceEdit,
} from "@/lib/services/hris-attendance";

export const createDeviceAction = hrFormAction({ schema: deviceSchema, permission: "manageAccounts" }, async (input, viewer) => {
  const key = await createDevice(viewer, input);
  return {
    status: "success",
    message: `Machine key (shown only now — copy it into the bridge's settings on the office computer):\n${key}`,
  };
});

export const revokeDeviceAction = hrFormAction({ schema: z.object({ id: z.uuid() }), permission: "manageAccounts" }, async ({ id }, viewer) => {
  await revokeDevice(viewer, id);
});

export const linkDeviceUserAction = hrFormAction(
  { schema: z.object({ deviceUserId: z.string().min(1).max(40), employeeId: z.uuid("required") }), permission: "manageEmployees" },
  async ({ deviceUserId, employeeId }, viewer) => {
    await linkDeviceUser(viewer, deviceUserId, employeeId);
  },
);

export const ignoreDeviceUserAction = hrFormAction({ schema: z.object({ deviceUserId: z.string().min(1).max(40) }), permission: "manageEmployees" }, async ({ deviceUserId }, viewer) => {
  await ignoreDeviceUser(viewer, deviceUserId);
});

export const saveAttendanceEditAction = hrFormAction({ schema: editSchema, permission: "editAttendance" }, async (input, viewer) => {
  await saveAttendanceEdit(viewer, input);
  return { status: "success", message: "Saved. The machine won't change this day." };
});

export const deleteAttendanceEditAction = hrFormAction(
  { schema: z.object({ employeeId: z.uuid(), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), permission: "editAttendance" },
  async ({ employeeId, day }, viewer) => {
    await deleteAttendanceEdit(viewer, employeeId, day);
  },
);
