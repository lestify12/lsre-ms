"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { submitEnquiry } from "@/lib/services/website";

export type EnquiryState = { status: "idle" | "sent" | "error"; error?: "fields" | "contact" | "busy" | "failed"; fields?: Record<string, string> };

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(/^[+\d\s()-]*$/)
    .optional()
    .transform((v) => v || undefined),
  email: z
    .union([z.email().max(200), z.literal("")])
    .optional()
    .transform((v) => v || undefined),
  message: z.string().trim().max(2000).optional(),
  interest: z.enum(["buy", "rent", "sell", "offplan", "invest"]).optional(),
  listing: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9-]*$/)
    .optional()
    .transform((v) => v || undefined),
  project: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => v || undefined),
});

/** The website's enquiry forms: the enquiry becomes a lead in the CRM. */
export async function sendEnquiryAction(_prev: EnquiryState, formData: FormData): Promise<EnquiryState> {
  const raw = Object.fromEntries(
    ["name", "phone", "email", "message", "interest", "listing", "project"].map((k) => [k, String(formData.get(k) ?? "")]),
  );
  // A field people never see: forms that fill it in are robots. Answer as if it worked.
  if (String(formData.get("company_website") ?? "")) return { status: "sent" };
  const parsed = schema.safeParse({ ...raw, interest: raw.interest || undefined });
  if (!parsed.success) return { status: "error", error: "fields", fields: raw };
  const d = parsed.data;
  if (!d.phone && !d.email) return { status: "error", error: "contact", fields: raw };
  const h = await headers();
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
  try {
    const res = await submitEnquiry(
      { name: d.name, phone: d.phone, email: d.email, message: [d.project ? `Website enquiry about the ${d.project} project` : null, d.message].filter(Boolean).join("\n\n") || undefined, interest: d.interest, listingReference: d.listing },
      ip,
    );
    if (!res.ok) return { status: "error", error: "busy", fields: raw };
    return { status: "sent" };
  } catch (err) {
    console.error("website enquiry failed", err instanceof Error ? err.message : "");
    return { status: "error", error: "failed", fields: raw };
  }
}
