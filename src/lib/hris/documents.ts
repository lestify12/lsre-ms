/** HRIS documents: categories, allowed files and expiry. Pure. */

export const DOC_CATEGORIES = ["Contract", "Offer letter", "Passport", "Visa", "Emirates ID", "Labour card", "Health insurance", "Certificate", "Other"];

/** Identity documents are stored encrypted (and so can be at most 4 MB on the hosted storage). */
const SENSITIVE = /passport|visa|emirates|\bid\b|labou?r card|residen|national/i;
export const isSensitiveCategory = (category: string) => SENSITIVE.test(category);

export const ALLOWED_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
export const ACCEPT = Object.keys(ALLOWED_TYPES)
  .map((e) => `.${e}`)
  .join(",");

/** The stored type for a file, from its name (browsers' reported types vary), or null when not allowed. */
export function documentMime(fileName: string): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return ALLOWED_TYPES[ext] ?? null;
}

export type ExpiryState = "expired" | "soon" | "ok" | null;
export const EXPIRY_SOON_DAYS = 60;

/** Days until a date (negative once past), from `today` (both YYYY-MM-DD). */
export function daysUntil(date: string, today: string) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function expiryState(date: string | null, today: string): ExpiryState {
  if (!date) return null;
  const d = daysUntil(date, today);
  if (d < 0) return "expired";
  if (d <= EXPIRY_SOON_DAYS) return "soon";
  return "ok";
}

export const SIGNATURE_TERMS = [
  "I adopt the signature drawn above as my official electronic signature for use within the LSRE HRIS.",
  "I authorize the LSRE HRIS to apply this saved signature on my behalf to documents issued to me through the system, including company asset handover letters and related acknowledgments, when I choose to sign with it.",
  "I agree that any document so signed shall be treated as validly executed by me and shall have the same legal force and effect as my handwritten (wet-ink) signature, and is admissible as evidence in accordance with UAE Federal Decree-Law No. 46 of 2021 on Electronic Transactions and Trust Services.",
  "I understand each application of my signature is recorded with my name and the date and time captured and stored by the system, which together constitute conclusive proof of my authorization and agreement.",
  "I confirm this authorization is given freely and remains in effect until I revoke it by removing my saved signature in my profile; revocation does not affect documents already signed.",
];

export const SIGNATURE_TERMS_TEXT =
  "DIGITAL SIGNATURE AUTHORIZATION — By saving my signature and confirming below, I, the undersigned employee of Luxe Signature Real Estate L.L.C: " +
  SIGNATURE_TERMS.map((t, i) => `(${i + 1}) ${t}`).join(" ");
