"use server";

import { z } from "zod";
import { hrFormAction } from "@/lib/hris/actions";
import { addAdjustment, adjustmentSchema, closeMonth, deleteAdjustment, reopenMonth } from "@/lib/services/hris-payroll";

const monthSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "invalid") });
const ym = (m: string) => m.split("-").map(Number) as [number, number];
const aedFmt = (n: number) => `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const addAdjustmentAction = hrFormAction({ schema: adjustmentSchema, permission: "seePayroll" }, async (input, viewer) => {
  await addAdjustment(viewer, input);
});

export const deleteAdjustmentAction = hrFormAction({ schema: z.object({ id: z.uuid() }), permission: "seePayroll" }, async ({ id }, viewer) => {
  await deleteAdjustment(viewer, id);
});

export const closeMonthAction = hrFormAction({ schema: monthSchema, permission: "seePayroll" }, async ({ month }, viewer) => {
  const t = await closeMonth(viewer, ...ym(month));
  return { status: "success", message: `Closed. Net pay ${aedFmt(t.net)}. Staff can now see their payslips.` };
});

export const reopenMonthAction = hrFormAction({ schema: monthSchema, permission: "seePayroll" }, async ({ month }, viewer) => {
  await reopenMonth(viewer, ...ym(month));
});
