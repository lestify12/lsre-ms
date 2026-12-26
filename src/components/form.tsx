"use client";

import {
  createContext,
  startTransition,
  use,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useI18n } from "@/i18n/client";
import { DatePicker } from "./date-picker";
import { SAVED_EVENT, useDrawer } from "./drawer";
import { idleState, type ActionState, type FormActionFn } from "@/lib/action-state";
import { Alert, buttonClass, cn } from "./ui";

const FormContext = createContext<{ state: ActionState; pending: boolean }>({ state: idleState, pending: false });

export function useFormState() {
  return use(FormContext);
}

/**
 * A form bound to a Server Action created with `formAction()`.
 * Keeps typed values on error (the form is not reset), shows the translated error,
 * and per-field validation messages through <Field>.
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel,
  submitVariant = "primary",
  className,
  resetOnSuccess = false,
  successMessage,
  confirm,
  inline = false,
  submitIcon,
}: {
  action: FormActionFn;
  children?: ReactNode;
  submitLabel?: string;
  /** Button text while it runs; "Saving…" if not given. */
  pendingLabel?: string;
  submitVariant?: "primary" | "secondary" | "danger" | "ghost";
  className?: string;
  resetOnSuccess?: boolean;
  successMessage?: string;
  /** Ask the user to confirm before submitting. */
  confirm?: string;
  /** Lay out fields and button in one row. */
  inline?: boolean;
  /** Show this icon as the button, with submitLabel as its tooltip and accessible name. */
  submitIcon?: ReactNode;
}) {
  const { m } = useI18n();
  const [state, formAction, submitting] = useActionState(action, idleState);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const pending = submitting || uploading;
  const formRef = useRef<HTMLFormElement>(null);

  const drawer = useDrawer();
  // A message from the server (e.g. "sent for approval") is worth reading; a plain "Saved" is not.
  const hasMessage = state.status === "success" && Boolean(state.notice === "pending_approval" || state.message || (!drawer && successMessage));

  useEffect(() => {
    if (state.status !== "success") return;
    // In a drawer: done, so close it, unless there is something to read (then the person closes it).
    if (drawer && !hasMessage) {
      drawer.close();
      window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: successMessage ?? m.common.saved }));
    }
    else if (resetOnSuccess) formRef.current?.reset();
  }, [state, resetOnSuccess, drawer, hasMessage, successMessage, m]);

  return (
    <FormContext value={{ state, pending }}>
      <form
        ref={formRef}
        noValidate
        className={cn(inline ? "flex flex-wrap items-end gap-3" : "space-y-4", className)}
        onSubmit={(event) => {
          event.preventDefault();
          if (confirm && !window.confirm(confirm)) return;
          // Include the clicked button's name/value so one form can offer several intents.
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const data = new FormData(event.currentTarget, submitter instanceof HTMLButtonElement && submitter.name ? submitter : null);
          const files = [...data.entries()].filter((e): e is [string, File] => e[1] instanceof File && e[1].size > 0);
          if (files.length === 0) {
            startTransition(() => formAction(data));
            return;
          }
          setUploadError(null);
          setUploading(true);
          uploadDirect(data, files)
            .then(
              () => startTransition(() => formAction(data)),
              (err: unknown) => setUploadError(err instanceof Error ? err.message : "upload_failed"),
            )
            .finally(() => setUploading(false));
        }}
      >
        {uploadError ? <Alert tone="red">{m.errors[uploadError as keyof typeof m.errors] ?? m.errors.upload_failed}</Alert> : null}
        {state.status === "error" && !inline ? <FormError state={state} /> : null}
        {state.status === "success" && state.notice === "pending_approval" ? (
          <Alert tone="amber">{m.approvals.sentForApproval}</Alert>
        ) : state.status === "success" && (state.message ?? successMessage) ? (
          <Alert tone="green"><span className="whitespace-pre-line">{state.message ?? successMessage}</span></Alert>
        ) : null}
        {children}
        {submitLabel ? (
          <div
            className={cn(
              inline ? "" : "flex justify-end",
              // In a drawer the button stays at the bottom, in view, however long the form is.
              drawer && !inline && "sticky -bottom-5 z-10 -mx-5 -mb-5 border-t border-zinc-200 bg-white px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
            )}
          >
            {submitIcon ? (
              <button
                type="submit"
                disabled={pending}
                aria-label={submitLabel}
                title={submitLabel}
                className="grid size-8 place-items-center rounded-md text-zinc-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
              >
                {submitIcon}
              </button>
            ) : (
              <button type="submit" disabled={pending} className={buttonClass(submitVariant, inline ? "sm" : "md")}>
                {pending ? (pendingLabel ?? m.common.saving) : submitLabel}
              </button>
            )}
          </div>
        ) : null}
        {state.status === "error" && inline ? (
          <div className="w-full">
            <FormError state={state} />
          </div>
        ) : null}
      </form>
    </FormContext>
  );
}

/**
 * Where the server asks for it (hosting that caps request size), uploads the chosen files straight to storage
 * and puts a signed token in the form in place of each file (field name + "__upload", see src/lib/uploads.ts).
 * Otherwise leaves the form as it is. Throws an Error whose message is an error code.
 */
async function uploadDirect(data: FormData, files: [string, File][]) {
  const res = await fetch("/api/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files: files.map(([, f]) => ({ name: f.name, type: f.type, size: f.size })) }),
  }).catch(() => null);
  if (!res) throw new Error("upload_failed");
  if (res.status === 413) throw new Error("file_too_large");
  // Not signed in as staff (e.g. the investor portal) or not available: send the files with the form.
  if (res.status === 401 || res.status === 404) return;
  if (!res.ok) throw new Error("upload_failed");
  const answer = (await res.json()) as { direct: boolean; uploads?: { url: string; headers: Record<string, string>; token: string }[] };
  if (!answer.direct || !answer.uploads) return;
  const uploads = answer.uploads;
  await Promise.all(
    files.map(async ([, file], i) => {
      const put = await fetch(uploads[i].url, { method: "PUT", headers: uploads[i].headers, body: file }).catch(() => null);
      if (!put?.ok) throw new Error("upload_failed");
    }),
  );
  for (const name of new Set(files.map(([n]) => n))) data.delete(name);
  files.forEach(([name], i) => data.append(`${name}__upload`, uploads[i].token));
}

function FormError({ state }: { state: Extract<ActionState, { status: "error" }> }) {
  const { m } = useI18n();
  const detail = state.detail && state.code !== "possible_duplicate" ? ` (${state.detail})` : "";
  return <Alert tone="red">{(m.errors[state.code] ?? m.errors.unexpected) + detail}</Alert>;
}

export function Field({
  name,
  label,
  hint,
  required,
  children,
  className,
}: {
  name?: string;
  label: ReactNode;
  hint?: ReactNode;
  required?: boolean;
  children: (id: string) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const { m } = useI18n();
  const { state } = useFormState();
  const errorKey = name && state.status === "error" ? state.fieldErrors?.[name] : undefined;
  const error = errorKey ? (m.validation[errorKey as keyof typeof m.validation] ?? m.validation.invalid) : undefined;
  return (
    <div className={cn("group/field min-w-0", className)} data-invalid={error ? "" : undefined}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-zinc-700">
        {label}
        {required ? <span className="text-red-500"> *</span> : null}
      </label>
      {children(id)}
      {hint && !error ? <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">{hint}</p> : null}
      {error ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600" role="alert">
          <svg aria-hidden viewBox="0 0 20 20" className="size-3.5 shrink-0" fill="currentColor"><path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4a1 1 0 0 1 1 1v3.5a1 1 0 1 1-2 0V7a1 1 0 0 1 1-1Zm0 8.5a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z" /></svg>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass =
  "block w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-sm text-zinc-900 shadow-xs transition placeholder:text-zinc-400 hover:border-zinc-300 focus:border-brand-700 focus:outline-none focus:ring-4 focus:ring-brand-700/10 disabled:bg-zinc-100 disabled:text-zinc-400 group-data-[invalid]/field:border-red-400 group-data-[invalid]/field:ring-4 group-data-[invalid]/field:ring-red-400/10";

const FIELD_ICONS: Record<string, ReactNode> = {
  email: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  tel: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
  url: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ),
};

type InputProps = Omit<ComponentProps<"input">, "name" | "id"> & {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  fieldClassName?: string;
};

export function TextField({ name, label, hint, required, fieldClassName, className, prefix, ...rest }: InputProps & { /** Short text inside the box before the value, e.g. "AED". */ prefix?: string }) {
  const icon = rest.type ? FIELD_ICONS[rest.type] : undefined;
  return (
    <Field name={name} label={label} hint={hint} required={required} className={fieldClassName}>
      {(id) => (
        <div className="relative">
          {icon ? (
            <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute start-3.5 top-1/2 size-[17px] -translate-y-1/2 text-zinc-400" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
              {icon}
            </svg>
          ) : prefix ? (
            <span className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-zinc-400">{prefix}</span>
          ) : null}
          <input id={id} name={name} className={cn(inputClass, "h-11", icon ? "ps-10" : null, prefix ? "ps-13" : null, className)} required={required} {...rest} />
        </div>
      )}
    </Field>
  );
}

export function NumberField(props: InputProps & { prefix?: string }) {
  return <TextField inputMode="decimal" type="text" dir="ltr" {...props} />;
}

export function DateField({ name, label, hint, required, fieldClassName, defaultValue, min, max, disabled }: InputProps) {
  return (
    <Field name={name} label={label} hint={hint} required={required} className={fieldClassName}>
      {(id) => (
        <DatePicker
          id={id}
          name={name}
          required={required}
          disabled={disabled}
          defaultValue={defaultValue == null ? "" : String(defaultValue)}
          min={min == null ? undefined : String(min)}
          max={max == null ? undefined : String(max)}
        />
      )}
    </Field>
  );
}

export function TextAreaField({
  name,
  label,
  hint,
  required,
  fieldClassName,
  ...rest
}: Omit<ComponentProps<"textarea">, "name" | "id"> & { name: string; label: ReactNode; hint?: ReactNode; fieldClassName?: string }) {
  return (
    <Field name={name} label={label} hint={hint} required={required} className={fieldClassName}>
      {(id) => <textarea id={id} name={name} rows={3} className={cn(inputClass, "py-2.5 leading-relaxed")} {...rest} />}
    </Field>
  );
}

export type Option = { value: string; label: string };

export function SelectField({
  name,
  label,
  hint,
  required,
  options,
  placeholder,
  fieldClassName,
  ...rest
}: Omit<ComponentProps<"select">, "name" | "id"> & {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  options: Option[];
  /** Adds an empty first option. */
  placeholder?: string;
  fieldClassName?: string;
}) {
  return (
    <Field name={name} label={label} hint={hint} required={required} className={fieldClassName}>
      {(id) => (
        <div className="relative">
          <select id={id} name={name} className={cn(inputClass, "h-11 cursor-pointer appearance-none pe-10")} {...rest}>
            {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <svg aria-hidden viewBox="0 0 20 20" className="pointer-events-none absolute end-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400">
            <path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      )}
    </Field>
  );
}

/** An on/off switch; with `description` it is drawn as a card with a line explaining what it does. */
export function CheckboxField({
  name,
  label,
  defaultChecked,
  value,
  className,
  description,
}: {
  name: string;
  label: ReactNode;
  defaultChecked?: boolean;
  value?: string;
  className?: string;
  description?: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center justify-between gap-4 text-sm",
        description ? "rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3.5 hover:border-zinc-300" : "",
        className,
      )}
    >
      <span className="min-w-0">
        <span className={cn("block", description ? "font-medium text-zinc-900" : "text-zinc-700")}>{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-zinc-500">{description}</span> : null}
      </span>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="peer sr-only" />
        <span className="h-6 w-11 rounded-full bg-zinc-300 transition peer-checked:bg-brand-700 peer-focus-visible:ring-4 peer-focus-visible:ring-brand-700/15" />
        <span className="absolute start-0.5 top-0.5 size-5 rounded-full bg-white shadow-sm transition peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
      </span>
    </label>
  );
}

export function FileField({
  name,
  label,
  hint,
  required,
  accept,
  multiple,
}: {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  required?: boolean;
  accept?: string;
  multiple?: boolean;
}) {
  return (
    <Field name={name} label={label} hint={hint} required={required}>
      {(id) => (
        <input
          id={id}
          name={name}
          type="file"
          accept={accept}
          multiple={multiple}
          className="block w-full text-sm text-zinc-700 file:me-3 file:rounded-md file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-zinc-200"
        />
      )}
    </Field>
  );
}

/** Grid wrapper for form fields. */
export function FieldGrid({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  return (
    // Columns follow the room the form has (a page or a drawer), not the screen.
    <div className="@container">
      <div
        className={cn(
          "grid grid-cols-1 gap-4",
          cols === 2 && "@md:grid-cols-2",
          cols === 3 && "@md:grid-cols-2 @3xl:grid-cols-3",
          cols === 4 && "@md:grid-cols-2 @4xl:grid-cols-4",
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** A row of submit buttons for a form with several (e.g. "Save draft" and "Submit"). In a drawer it stays at the bottom. */
export function FormActions({ children }: { children: ReactNode }) {
  const drawer = useDrawer();
  return (
    <div
      className={cn(
        "flex flex-wrap justify-end gap-2",
        drawer && "sticky -bottom-5 z-10 -mx-5 -mb-5 border-t border-zinc-200 bg-white px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
      )}
    >
      {children}
    </div>
  );
}
