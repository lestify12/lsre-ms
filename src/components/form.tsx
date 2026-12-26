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
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-zinc-700">
        {label}
        {required ? <span className="text-red-600"> *</span> : null}
      </label>
      {children(id)}
      {hint && !error ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
      {error ? (
        <p className="mt-1 text-xs text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const inputClass =
  "block w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm placeholder:text-zinc-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600 disabled:bg-zinc-100";

type InputProps = Omit<ComponentProps<"input">, "name" | "id"> & {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  fieldClassName?: string;
};

export function TextField({ name, label, hint, required, fieldClassName, className, ...rest }: InputProps) {
  return (
    <Field name={name} label={label} hint={hint} required={required} className={fieldClassName}>
      {(id) => <input id={id} name={name} className={cn(inputClass, className)} {...rest} />}
    </Field>
  );
}

export function NumberField(props: InputProps) {
  return <TextField inputMode="decimal" type="text" dir="ltr" {...props} />;
}

export function DateField(props: InputProps) {
  return <TextField type="date" {...props} />;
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
      {(id) => <textarea id={id} name={name} rows={3} className={inputClass} {...rest} />}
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
        <select id={id} name={name} className={inputClass} {...rest}>
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function CheckboxField({
  name,
  label,
  defaultChecked,
  value,
  className,
}: {
  name: string;
  label: ReactNode;
  defaultChecked?: boolean;
  value?: string;
  className?: string;
}) {
  return (
    <label className={cn("flex items-center gap-2 text-sm text-zinc-700", className)}>
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        className="size-4 rounded border-zinc-300 text-brand-700 focus:ring-brand-600"
      />
      {label}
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
