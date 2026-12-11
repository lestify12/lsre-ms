import type { ErrorCode } from "./errors";

/** Result of a form Server Action, consumed by <ActionForm>. */
export type ActionState =
  | { status: "idle" }
  | {
      status: "success";
      message?: string;
      /** The change was sent for approval instead of being made. */
      notice?: "pending_approval";
    }
  | {
      status: "error";
      code: ErrorCode;
      detail?: string;
      /** field name → validation message key (see messages.validation) */
      fieldErrors?: Record<string, string>;
    };

export const idleState: ActionState = { status: "idle" };

export type FormActionFn = (prev: ActionState, formData: FormData) => Promise<ActionState>;
