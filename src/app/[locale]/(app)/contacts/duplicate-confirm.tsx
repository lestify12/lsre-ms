"use client";

import { CheckboxField, useFormState } from "@/components/form";
import { Alert } from "@/components/ui";
import { useI18n } from "@/i18n/client";

/** Shown after the server reports a possible duplicate: lists the matches and lets the user confirm. */
export function DuplicateConfirm() {
  const { m } = useI18n();
  const { state } = useFormState();
  if (state.status !== "error" || state.code !== "possible_duplicate") return null;
  return (
    <div className="space-y-2">
      {state.detail ? <Alert tone="amber">{state.detail}</Alert> : null}
      <CheckboxField name="confirmDuplicate" label={m.contacts.duplicateConfirm} />
    </div>
  );
}
