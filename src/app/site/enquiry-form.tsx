"use client";

import { useActionState } from "react";
import { sendEnquiryAction, type EnquiryState } from "@/actions/website";

const ERRORS: Record<NonNullable<EnquiryState["error"]>, string> = {
  fields: "Check your name and details, then send again.",
  contact: "Add a phone number or an email so we can reply.",
  busy: "Too many messages from your connection. Try again in an hour, or message us on WhatsApp.",
  failed: "Couldn’t send just now. Try again in a moment.",
};

const input =
  "mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-[16px] text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-900 sm:text-[15px]";
const label = "block text-[13px] font-medium text-zinc-700";

/** The website's enquiry form; what is sent becomes a lead in the CRM. */
export function EnquiryForm({
  listing,
  project,
  interest,
  submitLabel = "Send",
}: {
  listing?: string;
  /** An off-plan project's name, added to the lead's notes. */
  project?: string;
  interest?: "buy" | "rent" | "sell" | "offplan" | "invest";
  submitLabel?: string;
}) {
  const [state, action, pending] = useActionState(sendEnquiryAction, { status: "idle" });
  if (state.status === "sent") {
    return (
      <div role="status" className="rounded-lg bg-zinc-100 p-5">
        <p className="font-semibold text-zinc-950">Sent.</p>
        <p className="mt-1 text-sm text-zinc-600">An agent will call you shortly.</p>
      </div>
    );
  }
  const f = state.fields ?? {};
  return (
    <form action={action} className="space-y-3">
      {listing ? <input type="hidden" name="listing" value={listing} /> : null}
      {project ? <input type="hidden" name="project" value={project} /> : null}
      {listing && interest ? <input type="hidden" name="interest" value={interest} /> : null}
      {/* Left empty by people; robots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Company website
          <input type="text" name="company_website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div>
        <label className={label} htmlFor="enq-name">
          Name
        </label>
        <input id="enq-name" name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={f.name} className={input} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="enq-phone">
            Phone / WhatsApp
          </label>
          <input id="enq-phone" name="phone" type="tel" inputMode="tel" maxLength={40} autoComplete="tel" placeholder="+971" defaultValue={f.phone} className={input} />
        </div>
        <div>
          <label className={label} htmlFor="enq-email">
            Email
          </label>
          <input id="enq-email" name="email" type="email" maxLength={200} autoComplete="email" defaultValue={f.email} className={input} />
        </div>
      </div>
      {listing ? null : (
        <div>
          <label className={label} htmlFor="enq-interest">
            Interested in
          </label>
          <select id="enq-interest" name="interest" defaultValue={f.interest || interest || ""} className={input}>
            <option value="">Choose</option>
            <option value="buy">Buying</option>
            <option value="rent">Renting</option>
            <option value="sell">Selling</option>
            <option value="offplan">Off-plan</option>
            <option value="invest">Investing</option>
          </select>
        </div>
      )}
      <div>
        <label className={label} htmlFor="enq-message">
          Message <span className="font-normal text-zinc-400">(optional)</span>
        </label>
        <textarea id="enq-message" name="message" rows={3} maxLength={2000} defaultValue={f.message} className={input} />
      </div>
      {state.status === "error" && state.error ? (
        <p role="alert" className="text-sm text-red-700">
          {ERRORS[state.error]}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="h-11 w-full rounded-lg bg-zinc-950 px-6 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60">
        {pending ? "Sending…" : submitLabel}
      </button>
    </form>
  );
}
