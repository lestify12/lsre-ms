"use server";

import { z } from "zod";
import { formAction } from "@/lib/actions";
import { resolveAmlReport } from "@/lib/services/compliance";
import { checkbox, id, optText } from "@/lib/validation";

export const resolveAmlReportAction = formAction(
  { permission: "reviewCompliance", schema: z.object({ reportId: id(), goamlReference: optText(), notRequired: checkbox() }) },
  async ({ reportId, ...input }, user) => {
    await resolveAmlReport(user, reportId, input);
  },
);
