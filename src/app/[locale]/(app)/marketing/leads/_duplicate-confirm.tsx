"use client";

import { CheckboxField, useFormState } from "@/components/form";

/** Shown only after the server reports a possible duplicate, so the user confirms on purpose. */
export function DuplicateConfirm({ label }: { label: string }) {
  const { state } = useFormState();
  if (state.status !== "error" || state.code !== "possible_duplicate_lead") return null;
  return <CheckboxField name="confirmDuplicate" label={label} className="rounded-md border border-amber-200 bg-amber-50 p-3" />;
}
