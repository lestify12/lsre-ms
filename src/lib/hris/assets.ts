/** HRIS company assets: statuses, conditions and the letters' wording (from the old HRIS). Pure. */

export const ASSET_STATUSES = ["available", "assigned", "repair", "lost", "retired"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  available: "Available",
  assigned: "Assigned",
  repair: "In Repair",
  lost: "Lost / Stolen",
  retired: "Retired",
};

export const CONDITIONS = ["new", "good", "fair", "poor"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CONDITION_LABEL: Record<Condition, string> = { new: "New", good: "Good", fair: "Fair", poor: "Poor" };

export const ASSET_CATEGORIES = ["Laptop", "Mobile phone", "SIM card", "Tablet", "Monitor", "Car", "Access card", "Furniture", "Other"];

export const EVENT_LABEL: Record<string, string> = {
  added: "Added",
  assigned: "Given to",
  returned: "Returned by",
  repair: "Sent for repair",
  available: "Back in stock",
  lost: "Lost / stolen",
  retired: "Retired",
};

export type LetterTerms = "general" | "sim";

/** Phones and SIM cards get the SIM-card terms. */
export function defaultTerms(a: { name: string; category: string | null }): LetterTerms {
  return /phone|sim|mobile/i.test(`${a.category ?? ""} ${a.name}`) ? "sim" : "general";
}

export type LetterData = {
  company: string;
  licence: string;
  /** dd-mm-yyyy */
  date: string;
  name: string;
  designation: string;
  item: string;
  description: string;
  terms?: LetterTerms;
  returnCondition?: Condition;
  deduction?: number;
  notes?: string;
};

export function assetDescription(a: { category: string | null; serial: string | null; tag: string }) {
  return [a.category, a.serial ? `S/N: ${a.serial}` : null, a.tag].filter(Boolean).join(" · ");
}

export const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

export const E_SIGN_CLAUSE =
  "The parties agree that this document may be executed by electronic signature. The Employee acknowledges and agrees that signing electronically (including by drawing or applying a signature on screen, or via a previously authorized saved signature) constitutes a valid, binding, and enforceable signature that is the legal equivalent of a handwritten (wet-ink) signature, and is admissible as evidence in accordance with UAE Federal Decree-Law No. 46 of 2021 on Electronic Transactions and Trust Services. The Employee consents to transact and sign electronically and agrees that the electronic record — together with the signatory's name and the date and time captured and stored by the LSRE HRIS — shall be deemed an original and conclusive proof of the Employee's receipt of, and agreement to, the terms of this letter.";

/** The handover letter's terms: [heading, intro, [title, text][], closing note]. */
export function handoverTerms(terms: LetterTerms, company: string) {
  if (terms === "sim") {
    return {
      heading: "COMPANY SIM CARD AND PHONE HANDOVER, USAGE RESPONSIBILITY, AND TERMINATION OF SERVICE",
      intro:
        "We are pleased to provide you with a company SIM card for official business communication. This letter outlines the terms and conditions associated with the usage of the company-provided mobile package and the procedures to be followed in the event of termination of employment.",
      clauses: [
        ["Official Use Only", "The company SIM card is intended for official business use only. Any personal use is strictly prohibited."],
        [
          "Usage Limits",
          "The company has provided a specific mobile package that includes a predetermined amount of talk time, messages, and data. If your usage exceeds these limits, you will be responsible for any additional charges incurred.",
        ],
        [
          "Return of SIM Card upon Termination",
          `In the event of termination of your employment with ${company} for any reason whatsoever, you are required to return the company SIM card and any associated equipment immediately.`,
        ],
      ] as [string, string][],
      note: "Please activate WhatsApp within 24 hours of receiving the SIM card.",
    };
  }
  return {
    heading: "COMPANY ASSET USAGE, RESPONSIBILITY, AND RETURN",
    intro:
      "We are pleased to provide you with the company asset(s) listed above to enable you to carry out your duties. This letter outlines the terms and conditions for the use, care, and return of company property.",
    clauses: [
      ["Official Use Only", "The asset is provided for official business use and must be used responsibly and in accordance with company policy."],
      [
        "Care & Safekeeping",
        "You are responsible for keeping the asset in good working condition and for protecting it against loss, theft, or damage. Any loss or damage arising from negligence, misuse, or failure to take reasonable care may be recovered from you and/or deducted from your dues in accordance with applicable UAE law.",
      ],
      [
        "No Unauthorized Transfer or Modification",
        "You shall not sell, lend, pledge, modify, or transfer the asset to any third party, nor install unauthorized software or alter the asset, without prior written approval from the company.",
      ],
      [
        "Return upon Termination",
        `In the event of termination of your employment with ${company} for any reason whatsoever, you are required to return the asset and all associated accessories immediately and in good condition, fair wear and tear excepted.`,
      ],
    ] as [string, string][],
    note: null,
  };
}

export const HANDOVER_ACK =
  "By signing below, you acknowledge that you have received the company asset(s) described above in good working condition, accept full responsibility for their proper use, care and safekeeping, and agree to return them upon termination of your employment.";

export const RETURN_RELEASE =
  "Upon the company's acceptance of the returned asset(s) in the condition stated, the employee is released from further responsibility for the said asset(s), save for any loss, shortage or damage expressly noted above.";
