import "server-only";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionState, FormActionFn } from "./action-state";
import { requireActionUser } from "./auth/session";
import type { CurrentUser, Permission } from "./auth/permissions";
import { toErrorCode } from "./errors";
import { discardUploads, resolveDirectUploads } from "./uploads";
import { flushOutboundAfterResponse } from "./outbound";

/** Converts FormData to a plain object. Repeated keys become arrays; empty file inputs are dropped. */
export function formDataToObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (typeof value !== "string" && value.size === 0) continue;
    if (key in out) {
      const existing = out[key];
      out[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

/**
 * Wraps a form Server Action: checks the user and permission, validates input with `schema`,
 * and turns business-rule and database errors into user-facing error codes.
 */
export function formAction<S extends z.ZodType>(
  options: { schema: S; permission?: Permission },
  handler: (input: z.infer<S>, user: CurrentUser) => Promise<ActionState | void>,
): FormActionFn {
  return async (_prev, formData) => {
    // Files the browser uploaded straight to storage; deleted once the action has stored what it keeps.
    const uploadKeys: string[] = [];
    try {
      const user = await requireActionUser(options.permission);
      await resolveDirectUploads(formData, user.id, uploadKeys);
      const parsed = options.schema.safeParse(formDataToObject(formData));
      if (!parsed.success) {
        return { status: "error", code: "invalid_input", fieldErrors: fieldErrorsFrom(parsed.error) };
      }
      const result = (await handler(parsed.data, user)) ?? { status: "success" };
      if (result.status === "success") {
        refresh();
        flushOutboundAfterResponse();
      }
      return result;
    } catch (err) {
      unstable_rethrow(err);
      const mapped = toErrorCode(err);
      if (mapped) return { status: "error", ...mapped };
      console.error("Unexpected action error", err);
      return { status: "error", code: "unexpected" };
    } finally {
      if (uploadKeys.length) await discardUploads(uploadKeys);
    }
  };
}

/** Like formAction, for forms used without a staff sign-in (the investor portal). The handler checks access itself. */
export function publicFormAction<S extends z.ZodType>(
  options: { schema: S },
  handler: (input: z.infer<S>) => Promise<ActionState | void>,
): FormActionFn {
  return async (_prev, formData) => {
    try {
      const parsed = options.schema.safeParse(formDataToObject(formData));
      if (!parsed.success) {
        return { status: "error", code: "invalid_input", fieldErrors: fieldErrorsFrom(parsed.error) };
      }
      return (await handler(parsed.data)) ?? { status: "success" };
    } catch (err) {
      unstable_rethrow(err);
      const mapped = toErrorCode(err);
      if (mapped) return { status: "error", ...mapped };
      console.error("Unexpected action error", err);
      return { status: "error", code: "unexpected" };
    }
  };
}
