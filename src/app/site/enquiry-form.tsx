"use client";

import { useActionState } from "react";
import { sendEnquiryAction, type EnquiryState } from "@/actions/website";

const ERRORS: Record<NonNullable<EnquiryState["error"]>, string> = {
  fields: "Please check your name and details, then send again.",
  contact: "Please give a phone number or an email address so we can reply.",
  busy: "We've received several messages from your connection. Please try again in an hour, or message us on WhatsApp.",
  failed: "Your message couldn't be sent just now. Please try again in a moment.",
};

const input =
  "mt-1.5 block w-full rounded-sm border border-[#d9d1c3] bg-white px-3.5 py-2.5 text-[15px] text-[#1c1a17] outline-none placeholder:text-[#a89f8f] focus:border-[#9a7b4f] focus:ring-2 focus:ring-[#9a7b4f]/20";
const label = "block text-[12px] font-medium tracking-wide text-[#5e574c]";

/** The website's enquiry form; what is sent becomes a lead in the CRM. */
export function EnquiryForm({
  listing,
  interest,
  submitLabel = "Send enquiry",
  dark = false,
}: {
  listing?: string;
  interest?: "buy" | "sell" | "offplan" | "invest";
  submitLabel?: string;
  dark?: boolean;
}) {
  const [state, action, pending] = useActionState(sendEnquiryAction, { status: "idle" });
  if (state.status === "sent") {
    return (
      <div role="status" className={dark ? "text-[#efe6d6]" : "text-[#1c1a17]"}>
        <p className="font-display text-3xl">Thank you.</p>
        <p className={dark ? "mt-2 text-sm text-[#cfc6b6]" : "mt-2 text-sm text-[#5e574c]"}>
          Your message is with our team. An agent will contact you shortly, as soon as possible.
        </p>
      </div>
    );
  }
  const f = state.fields ?? {};
  return (
    <form action={action} className="space-y-4" noValidate={false}>
      {listing ? <input type="hidden" name="listing" value={listing} /> : null}
      {/* Left empty by people; robots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Company website
          <input type="text" name="company_website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div>
        <label className={dark ? `${label} text-[#cfc6b6]` : label} htmlFor="enq-name">
          Full name
        </label>
        <input id="enq-name" name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={f.name} className={input} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={dark ? `${label} text-[#cfc6b6]` : label} htmlFor="enq-phone">
            Phone or WhatsApp
          </label>
          <input id="enq-phone" name="phone" type="tel" inputMode="tel" maxLength={40} autoComplete="tel" placeholder="+971" defaultValue={f.phone} className={input} />
        </div>
        <div>
          <label className={dark ? `${label} text-[#cfc6b6]` : label} htmlFor="enq-email">
            Email
          </label>
          <input id="enq-email" name="email" type="email" maxLength={200} autoComplete="email" defaultValue={f.email} className={input} />
        </div>
      </div>
      {listing ? null : (
        <div>
          <label className={dark ? `${label} text-[#cfc6b6]` : label} htmlFor="enq-interest">
            I would like to
          </label>
          <select id="enq-interest" name="interest" defaultValue={f.interest || interest || ""} className={input}>
            <option value="">Choose one</option>
            <option value="buy">Buy a home</option>
            <option value="sell">Sell my property</option>
            <option value="offplan">Buy off-plan</option>
            <option value="invest">Invest</option>
          </select>
        </div>
      )}
      <div>
        <label className={dark ? `${label} text-[#cfc6b6]` : label} htmlFor="enq-message">
          Message <span className="font-normal opacity-70">(optional)</span>
        </label>
        <textarea id="enq-message" name="message" rows={4} maxLength={2000} defaultValue={f.message} className={input} />
      </div>
      {state.status === "error" && state.error ? (
        <p role="alert" className={dark ? "text-sm text-[#f3c9a8]" : "text-sm text-[#9b3b1f]"}>
          {ERRORS[state.error]}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={
          dark
            ? "w-full rounded-full bg-[#d9c7a3] px-6 py-3 text-sm font-medium text-[#1c1a17] hover:bg-[#e6d8bb] disabled:opacity-60 sm:w-auto"
            : "w-full rounded-full bg-[#1c1a17] px-6 py-3 text-sm font-medium text-[#faf8f4] hover:bg-[#3a352d] disabled:opacity-60 sm:w-auto"
        }
      >
        {pending ? "Sending…" : submitLabel}
      </button>
      <p className={dark ? "text-xs text-[#8a8173]" : "text-xs text-[#8a8173]"}>We use your details only to answer your enquiry.</p>
    </form>
  );
}
