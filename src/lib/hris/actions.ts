import "server-only";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionState, FormActionFn } from "../action-state";
import { fieldErrorsFrom, formDataToObject } from "../actions";
import { toErrorCode } from "../errors";
import { flushOutboundAfterResponse } from "../outbound";
import { discardUploads, resolveDirectUploads } from "../uploads";
import { requireHrAction, type HrViewer } from "./access";
import type { HrPermission } from "./rules";

/** Like formAction (src/lib/actions.ts), for HRIS forms: checks the HRIS viewer and permission, then validates. */
export function hrFormAction<S extends z.ZodType>(
  options: { schema: S; permission?: HrPermission },
  handler: (input: z.infer<S>, viewer: HrViewer) => Promise<ActionState | void>,
): FormActionFn {
  return async (_prev, formData) => {
    const uploadKeys: string[] = [];
    try {
      const viewer = await requireHrAction(options.permission);
      await resolveDirectUploads(formData, viewer.id, uploadKeys);
      const parsed = options.schema.safeParse(formDataToObject(formData));
      if (!parsed.success) return { status: "error", code: "invalid_input", fieldErrors: fieldErrorsFrom(parsed.error) };
      const result = (await handler(parsed.data, viewer)) ?? { status: "success" };
      if (result.status === "success") {
        refresh();
        flushOutboundAfterResponse();
      }
      return result;
    } catch (err) {
      unstable_rethrow(err);
      const mapped = toErrorCode(err);
      if (mapped) return { status: "error", ...mapped };
      console.error("Unexpected HRIS action error", err);
      return { status: "error", code: "unexpected" };
    } finally {
      if (uploadKeys.length) await discardUploads(uploadKeys);
    }
  };
}
