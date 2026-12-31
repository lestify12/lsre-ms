"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { hrFormAction } from "@/lib/hris/actions";
import {
  addHoliday,
  addRecordsForCrmUsers,
  createEvent,
  deleteEvent,
  deleteHoliday,
  employeeSchema,
  eventSchema,
  giveStaffAccount,
  holidaySchema,
  saveEmployee,
  setStaffAccountActive,
  staffAccountSchema,
} from "@/lib/services/hris";

const withId = employeeSchema.extend({ id: z.string().optional() });

export const saveEmployeeAction = hrFormAction({ schema: withId, permission: "manageEmployees" }, async ({ id, ...input }, viewer) => {
  const saved = await saveEmployee(viewer, id || null, input);
  // A change saves in place (its drawer closes); a new record opens its profile.
  if (!id) redirect(`/employees/${saved}`);
});

export const addCrmUsersAction = hrFormAction({ schema: z.object({}), permission: "manageEmployees" }, async (_input, viewer) => {
  const n = await addRecordsForCrmUsers(viewer);
  return { status: "success", message: n === 0 ? "Everyone in the CRM already has a staff record." : `Added ${n} staff record${n === 1 ? "" : "s"} from the CRM.` };
});

export const addHolidayAction = hrFormAction({ schema: holidaySchema, permission: "manageEmployees" }, async (input, viewer) => {
  await addHoliday(viewer, input);
});

export const deleteHolidayAction = hrFormAction({ schema: z.object({ day: z.string() }), permission: "manageEmployees" }, async ({ day }, viewer) => {
  await deleteHoliday(viewer, day);
});

export const createEventAction = hrFormAction({ schema: eventSchema, permission: "manageEmployees" }, async (input, viewer) => {
  await createEvent(viewer, input);
});

export const deleteEventAction = hrFormAction({ schema: z.object({ id: z.uuid() }), permission: "manageEmployees" }, async ({ id }, viewer) => {
  await deleteEvent(viewer, id);
});

export const giveStaffAccountAction = hrFormAction({ schema: staffAccountSchema, permission: "manageAccounts" }, async (input, viewer) => {
  await giveStaffAccount(viewer, input);
  return { status: "success", message: `${input.email} can now sign in to the HRIS with an emailed code.` };
});

export const setStaffAccountActiveAction = hrFormAction(
  { schema: z.object({ userId: z.uuid(), active: z.enum(["1", "0"]) }), permission: "manageAccounts" },
  async ({ userId, active }, viewer) => {
    await setStaffAccountActive(viewer, userId, active === "1");
  },
);
