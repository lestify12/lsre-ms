import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import type { HrViewer } from "@/lib/hris/access";
import type { HrRole } from "@/lib/hris/rules";
import { employeeSchema, saveEmployee } from "@/lib/services/hris";
import {
  assetSchema,
  assetStats,
  assetsHeldBy,
  assignAsset,
  changeAssetStatus,
  createAsset,
  deleteAsset,
  getAsset,
  getLetter,
  letterFile,
  listAssets,
  myPendingLetters,
  reissueHandover,
  returnAsset,
  signLetter,
  statusSchema,
  uploadSignedLetter,
} from "@/lib/services/hris-assets";
import { saveSignature } from "@/lib/services/hris-documents";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

async function viewer(email: string, hrRole: HrRole, employeeId: string | null = null): Promise<HrViewer> {
  const u = await userByEmail(email);
  return { ...u, hrRole, employeeId, firstName: u.fullName.split(" ")[0], avatarColor: "#1f3a5f" };
}

const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const png = () => `data:image/png;base64,${Buffer.concat([Buffer.from(PNG_1PX, "base64"), Buffer.alloc(300, 1)]).toString("base64")}`;

let admin: HrViewer;
let hr: HrViewer;
let staff: HrViewer;
let other: HrViewer;
let empId = "";
let otherId = "";
const assets: string[] = [];

beforeAll(async () => {
  admin = await viewer("admin@lsre.example", "it_head");
  hr = await viewer("compliance@lsre.example", "hr");
  empId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Asset", lastName: "Holder", jobTitle: "Property Consultant" }));
  otherId = await saveEmployee(admin, null, employeeSchema.parse({ firstName: "Other", lastName: "Person" }));
  staff = await viewer("agent.alex@lsre.example", "employee", empId);
  other = await viewer("agent.priya@lsre.example", "employee", otherId);
});

afterAll(async () => {
  await db.deleteFrom("hrAssets").where("id", "in", assets).execute();
  await db.deleteFrom("hrEmployees").where("id", "in", [empId, otherId]).execute();
});

const add = async (v: HrViewer, input: Record<string, string>) => {
  const id = await createAsset(v, assetSchema.parse(input));
  assets.push(id);
  return id;
};

describe("HRIS company assets", () => {
  it("is for HR and the IT Head only", async () => {
    expect(await errorCode(add(staff, { name: "Laptop" }))).toBe("forbidden");
    expect(await errorCode(listAssets(staff))).toBe("forbidden");
    const id = await add(hr, { name: "MacBook Air", category: "Laptop", serial: "C02TEST", cost: "4,500" });
    const { asset, events } = await getAsset(hr, id);
    expect(asset.tag).toMatch(/^AST-\d{5}$/);
    expect(asset.status).toBe("available");
    expect(Number(asset.cost)).toBe(4500);
    expect(events.map((e) => e.kind)).toEqual(["added"]);
  });

  it("gives an asset with a handover letter the person signs with a drawing", async () => {
    const id = await add(hr, { name: "Dell Monitor", category: "Monitor", serial: "MON1" });
    const letterId = await assignAsset(hr, { assetId: id, employeeId: empId, date: "2026-12-01" });
    expect(await errorCode(assignAsset(hr, { assetId: id, employeeId: otherId, date: null }))).toBe("asset_not_available");

    const { asset } = await getAsset(hr, id);
    expect(asset.status).toBe("assigned");
    expect(asset.assignedTo).toBe(empId);

    const l = await getLetter(staff, letterId);
    expect(l.kind).toBe("handover");
    expect(l.data).toMatchObject({ name: "Asset Holder", designation: "Property Consultant", item: "Dell Monitor", date: "01-12-2026", terms: "general" });
    expect(l.data.description).toContain("S/N: MON1");
    expect((await myPendingLetters(staff)).map((x) => x.id)).toContain(letterId);

    // Only the person can read and sign it (HR can read).
    expect(await errorCode(getLetter(other, letterId))).toBe("not_found");
    expect(await errorCode(signLetter(hr, { id: letterId, mode: "drawn", image: png() }))).toBe("not_found");
    expect(await errorCode(signLetter(staff, { id: letterId, mode: "drawn", image: "data:image/png;base64,AAAA" }))).toBe("signature_invalid");
    expect(await errorCode(signLetter(staff, { id: letterId, mode: "saved" }))).toBe("signature_not_saved");

    await signLetter(staff, { id: letterId, mode: "drawn", image: png() });
    const signed = await getLetter(hr, letterId);
    expect(signed.status).toBe("signed");
    expect(signed.signedName).toBe("Asset Holder");
    expect(signed.signedWith).toBe("drawn");
    const sig = await letterFile(staff, letterId, "signature");
    expect(sig && "bytes" in sig ? sig.bytes?.subarray(1, 4).toString() : "").toBe("PNG");
    expect(await errorCode(signLetter(staff, { id: letterId, mode: "drawn", image: png() }))).toBe("letter_not_pending");
    expect((await myPendingLetters(staff)).map((x) => x.id)).not.toContain(letterId);

    const held = await assetsHeldBy(staff, empId);
    expect(held.find((h) => h.id === id)?.letter?.status).toBe("signed");
    expect(await errorCode(assetsHeldBy(other, empId))).toBe("forbidden");
  });

  it("uses SIM terms for phones, signs with the saved signature and reissues unsigned letters", async () => {
    const id = await add(hr, { name: "iPhone 15", category: "Mobile phone" });
    const first = await assignAsset(hr, { assetId: id, employeeId: empId, date: null });
    expect((await getLetter(hr, first)).data.terms).toBe("sim");
    const second = await reissueHandover(hr, id, "general");
    expect(await errorCode(getLetter(hr, first))).toBe("not_found");
    expect((await getLetter(hr, second)).data.terms).toBe("general");

    await saveSignature(staff, { image: png(), consent: "on" });
    await signLetter(staff, { id: second, mode: "saved" });
    expect((await getLetter(staff, second)).signedWith).toBe("saved");
  });

  it("takes an asset back with a return acknowledgment HR can mark signed on paper", async () => {
    const id = await add(hr, { name: "ThinkPad", category: "Laptop", cost: "3000" });
    await assignAsset(hr, { assetId: id, employeeId: empId, date: null });
    const ret = await returnAsset(hr, { assetId: id, date: "2026-12-20", condition: "fair", after: "repair", deduction: 250, notes: "Cracked hinge" });
    const { asset, events } = await getAsset(hr, id);
    expect(asset.status).toBe("repair");
    expect(asset.assignedTo).toBeNull();
    expect(asset.condition).toBe("fair");
    expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(["returned", "repair"]));
    expect(Number(events.find((e) => e.kind === "returned")?.deduction)).toBe(250);
    expect(await errorCode(returnAsset(hr, { assetId: id, date: null, condition: "good", after: "available", deduction: null, notes: null }))).toBe("asset_not_assigned");

    const l = await getLetter(staff, ret);
    expect(l.kind).toBe("return");
    expect(l.data).toMatchObject({ returnCondition: "fair", deduction: 250, notes: "Cracked hinge", date: "20-12-2026" });

    expect(await errorCode(uploadSignedLetter(staff, { id: ret, file: new File(["%PDF-1.4"], "s.pdf") }))).toBe("forbidden");
    expect(await errorCode(uploadSignedLetter(hr, { id: ret, file: new File(["x"], "s.exe") }))).toBe("file_type_not_allowed");
    await uploadSignedLetter(hr, { id: ret, file: new File(["%PDF-1.4 signed"], "signed.pdf") });
    const up = await getLetter(hr, ret);
    expect(up.status).toBe("signed");
    expect(up.signedWith).toBe("upload");
    expect(await letterFile(hr, ret, "upload")).toMatchObject({ mime: "application/pdf" });
  });

  it("keeps repairs with the holder and ends the assignment when lost", async () => {
    const id = await add(hr, { name: "iPad", category: "Tablet" });
    await assignAsset(hr, { assetId: id, employeeId: empId, date: null });
    await changeAssetStatus(hr, statusSchema.parse({ assetId: id, status: "repair", vendor: "Fix It LLC", cost: "200" }));
    let a = (await getAsset(hr, id)).asset;
    expect([a.status, a.assignedTo]).toEqual(["repair", empId]);
    await changeAssetStatus(hr, statusSchema.parse({ assetId: id, status: "available" }));
    a = (await getAsset(hr, id)).asset;
    expect([a.status, a.assignedTo]).toEqual(["assigned", empId]);
    expect(await errorCode(changeAssetStatus(hr, statusSchema.parse({ assetId: id, status: "available" })))).toBe("asset_not_available");
    await changeAssetStatus(hr, statusSchema.parse({ assetId: id, status: "lost", deduction: "1200", note: "Left in taxi" }));
    a = (await getAsset(hr, id)).asset;
    expect([a.status, a.assignedTo]).toEqual(["lost", null]);
    const lost = (await getAsset(hr, id)).events.find((e) => e.kind === "lost");
    expect(Number(lost?.deduction)).toBe(1200);
  });

  it("filters, counts and deletes", async () => {
    const found = await listAssets(hr, { q: "C02TEST" });
    expect(found.map((a) => a.name)).toEqual(["MacBook Air"]);
    expect((await listAssets(hr, { status: "lost" })).map((a) => a.name)).toContain("iPad");
    const s = await assetStats(hr);
    expect(s.total).toBeGreaterThanOrEqual(5);
    expect(s.value).toBeGreaterThanOrEqual(7500);
    const id = assets.pop()!;
    await deleteAsset(admin, id);
    expect(await errorCode(getAsset(hr, id))).toBe("not_found");
  });
});
