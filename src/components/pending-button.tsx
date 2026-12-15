"use client";

import { useFormStatus } from "react-dom";

/** A submit button for a plain server-action form: disabled and relabelled while the form is being sent. */
export function PendingButton({ label, pendingLabel, className }: { label: string; pendingLabel: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={`${className ?? ""} disabled:opacity-60`}>
      {pending ? pendingLabel : label}
    </button>
  );
}
