"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { sendAction, type SendState } from "@/actions/webmail";

export type ComposeDefaults = {
  to: string;
  cc: string;
  subject: string;
  text: string;
  inReplyTo: string;
  references: string;
  answeredFolder: string;
  answeredUid: string;
  forwardFolder: string;
  forwardUid: string;
  forwardFiles: { name: string; size: string }[];
};

const ERRORS: Record<NonNullable<NonNullable<SendState>["error"]>, string> = {
  recipients: "Add at least one email address in To.",
  too_large: "The attachments are too large. Keep them under 4 MB in total, or send a link instead.",
  failed: "The email couldn't be sent. Check the addresses and try again.",
  auth: "The mail server didn't accept your password. Sign out and sign in again.",
};

const MAX_BYTES = 4 * 1024 * 1024;

function SendButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex h-10 items-center rounded-lg bg-zinc-900 px-5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
    >
      {pending ? "Sending…" : "Send"}
    </button>
  );
}

const field = "block w-full min-w-0 bg-transparent py-2.5 text-sm outline-none placeholder:text-zinc-400";

export function ComposeForm({ defaults, cancelHref }: { defaults: ComposeDefaults; cancelHref: string }) {
  const [state, action] = useActionState(sendAction, null);
  const [showCc, setShowCc] = useState(Boolean(defaults.cc));
  const [files, setFiles] = useState<File[]>([]);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const tooBig = total > MAX_BYTES;

  return (
    <form action={action} className="flex flex-col">
      <input type="hidden" name="inReplyTo" value={defaults.inReplyTo} />
      <input type="hidden" name="references" value={defaults.references} />
      <input type="hidden" name="answeredFolder" value={defaults.answeredFolder} />
      <input type="hidden" name="answeredUid" value={defaults.answeredUid} />
      <input type="hidden" name="forwardFolder" value={defaults.forwardFolder} />
      <input type="hidden" name="forwardUid" value={defaults.forwardUid} />

      {state?.error ? (
        <div role="alert" className="mx-4 mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 md:mx-6">
          {ERRORS[state.error]}
        </div>
      ) : null}

      <div className="divide-y divide-zinc-100 border-b border-zinc-200 px-4 md:px-6">
        <label className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-sm text-zinc-500">To</span>
          <input name="to" defaultValue={defaults.to} required autoComplete="email" inputMode="email" className={field} autoFocus={!defaults.to} />
          {!showCc ? (
            <button type="button" onClick={() => setShowCc(true)} className="shrink-0 text-sm text-zinc-500 hover:text-zinc-900">
              Cc/Bcc
            </button>
          ) : null}
        </label>
        {showCc ? (
          <>
            <label className="flex items-center gap-3">
              <span className="w-12 shrink-0 text-sm text-zinc-500">Cc</span>
              <input name="cc" defaultValue={defaults.cc} autoComplete="email" inputMode="email" className={field} />
            </label>
            <label className="flex items-center gap-3">
              <span className="w-12 shrink-0 text-sm text-zinc-500">Bcc</span>
              <input name="bcc" autoComplete="email" inputMode="email" className={field} />
            </label>
          </>
        ) : null}
        <label className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-sm text-zinc-500">Subject</span>
          <input name="subject" defaultValue={defaults.subject} className={field} />
        </label>
      </div>

      <textarea
        name="text"
        defaultValue={defaults.text}
        rows={16}
        autoFocus={Boolean(defaults.to)}
        aria-label="Message"
        className="min-h-[50dvh] w-full resize-y px-4 py-4 text-sm leading-6 outline-none md:px-6"
        onFocus={(e) => {
          // Replies start above the quoted text.
          if (defaults.text.startsWith("\n")) e.currentTarget.setSelectionRange(0, 0);
        }}
      />

      <div className="space-y-2 border-t border-zinc-200 px-4 py-3 md:px-6">
        {defaults.forwardFiles.length ? (
          <label className="flex items-start gap-2 text-sm text-zinc-700">
            <input type="checkbox" name="forwardFiles" value="1" defaultChecked className="mt-0.5 size-4" />
            <span>
              Include the original attachments:{" "}
              <span className="text-zinc-500">{defaults.forwardFiles.map((f) => `${f.name} (${f.size})`).join(", ")}</span>
            </span>
          </label>
        ) : null}
        <label className="block text-sm">
          <span className="text-zinc-700">Attach files</span>
          <input
            type="file"
            name="attachments"
            multiple
            onChange={(e) => setFiles(Array.from(e.currentTarget.files ?? []))}
            className="mt-1 block w-full text-sm text-zinc-600 file:me-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-zinc-800 hover:file:bg-zinc-200"
          />
        </label>
        <p className={tooBig ? "text-xs text-rose-700" : "text-xs text-zinc-500"}>
          {files.length ? `${(total / 1024 / 1024).toFixed(1)} MB of 4 MB. ` : ""}Up to 4 MB in total. For bigger files, send a link.
        </p>
      </div>

      <div className="sticky bottom-0 flex items-center gap-3 border-t border-zinc-200 bg-white px-4 py-3 md:px-6">
        <SendButton />
        <Link href={cancelHref} className="inline-flex h-10 items-center rounded-lg px-4 text-sm text-zinc-600 hover:bg-zinc-100">
          Discard
        </Link>
      </div>
    </form>
  );
}
