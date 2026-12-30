import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import type { HrViewer } from "@/lib/hris/access";
import type { HrRole } from "@/lib/hris/rules";
import { employeeSchema, saveEmployee } from "@/lib/services/hris";
import {
  addDocument,
  allDocuments,
  deleteDocument,
  listDocuments,
  readDocument,
  readSignature,
  removeSignature,
  saveSignature,
  signatureInfo,
  updateDocument,
} from "@/lib/services/hris-documents";
import { getObject } from "@/lib/storage";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

async function viewer(email: string, hrRole: HrRole, employeeId: string | null = null): Promise<HrViewer> {
  const u = await userByEmail(email);
  return { ...u, hrRole, employeeId, firstName: u.fullName.split(" ")[0], avatarColor: "#1f3a5f" };
}

const pdf = (name = "doc.pdf", text = "%PDF-1.4 test") => new File([text], name, { type: "application/pdf" });
// A tiny real PNG (1×1) padded past the minimum size with a text chunk.
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const png = () => {
  const head = Buffer.from(PNG_1PX, "base64");
  return `data:image/png;base64,${Buffer.concat([head, Buffer.alloc(300, 1)]).toString("base64")}`;
};

let admin: HrViewer;
let hr: HrViewer;
let staff: HrViewer;
let empId = "";
let otherId = "";

beforeAll(async () => {
  admin = await viewer("admin@lsre.example", "it_head");
  hr = await viewer("compliance@lsre.example", "hr");
  empId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Doc", lastName: "Tester" }));
  otherId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Other", lastName: "Tester" }));
  staff = await viewer("agent.alex@lsre.example", "employee", empId);
});

afterAll(async () => {
  await db.deleteFrom("hrEmployees").where("id", "in", [empId, otherId]).execute();
});

describe("HRIS documents", () => {
  it("stores documents, encrypting identity documents, for the person and HR only", async () => {
    const passportId = await addDocument(hr, { employeeId: empId, category: "Passport", name: "Passport", expiryDate: "2027-01-20", file: pdf("passport.pdf", "%PDF secret") });
    const contractId = await addDocument(staff, { employeeId: empId, category: "Contract", name: "Contract", expiryDate: null, file: pdf() });
    expect(await errorCode(addDocument(staff, { employeeId: otherId, category: "Visa", name: "Visa", expiryDate: null, file: pdf() }))).toBe("forbidden");
    expect(await errorCode(addDocument(hr, { employeeId: empId, category: "Other", name: "Bad", expiryDate: null, file: new File(["x"], "virus.exe") }))).toBe("file_type_not_allowed");

    const passport = await readDocument(staff, passportId);
    expect(passport.encrypted).toBe(true);
    expect((await getObject(passport.storageKey, { encrypted: false })).toString()).not.toContain("secret");
    expect((await getObject(passport.storageKey, { encrypted: true })).toString()).toBe("%PDF secret");
    expect((await readDocument(hr, contractId)).encrypted).toBe(false);

    const other = await viewer("agent.priya@lsre.example", "employee", otherId);
    expect(await errorCode(readDocument(other, passportId))).toBe("not_found");
    expect(await errorCode(listDocuments(other, empId))).toBe("forbidden");
    expect((await listDocuments(staff, empId)).map((d) => d.name).sort()).toEqual(["Contract", "Passport"]);

    // Only HR changes and removes.
    expect(await errorCode(deleteDocument(staff, contractId))).toBe("forbidden");
    await updateDocument(hr, { id: contractId, category: "Contract", name: "Employment contract", expiryDate: "2026-12-01" });
    const expiring = await allDocuments(hr, { expiring: true, today: "2027-01-01", q: "Tester" });
    expect(expiring.map((d) => d.name)).toEqual(["Employment contract", "Passport"]);
    expect(await errorCode(allDocuments(staff, { today: "2027-01-01" }))).toBe("forbidden");
    await deleteDocument(hr, contractId);
    expect((await listDocuments(hr, empId)).map((d) => d.name)).toEqual(["Passport"]);
  });

  it("saves a signature only with consent, and removes it", async () => {
    expect(await errorCode(saveSignature(staff, { image: png() }))).toBe("signature_consent_required");
    expect(await errorCode(saveSignature(staff, { image: "data:image/png;base64,AAAA", consent: "on" }))).toBe("signature_invalid");
    await saveSignature(staff, { image: png(), consent: "on" });
    const info = await signatureInfo(hr, empId);
    expect(info.saved).toBe(true);
    const row = await db.selectFrom("hrEmployees").select(["signatureConsentTerms"]).where("id", "=", empId).executeTakeFirstOrThrow();
    expect(row.signatureConsentTerms).toContain("Luxe Signature Real Estate");
    expect((await readSignature(staff, empId))?.subarray(1, 4).toString()).toBe("PNG");
    const other = await viewer("agent.priya@lsre.example", "employee", otherId);
    expect(await errorCode(readSignature(other, empId))).toBe("not_found");
    await removeSignature(staff);
    expect((await signatureInfo(staff, empId)).saved).toBe(false);
  });
});
