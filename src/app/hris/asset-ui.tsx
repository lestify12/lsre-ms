import Link from "next/link";
import { DateField, FileField, SelectField, TextAreaField, TextField } from "@/components/form";
import type { HrViewer } from "@/lib/hris/access";
import { ASSET_CATEGORIES, ASSET_STATUS_LABEL, CONDITIONS, CONDITION_LABEL, type AssetStatus, type LetterData } from "@/lib/hris/assets";
import { hrCan } from "@/lib/hris/rules";
import { assetsHeldBy, myPendingLetters } from "@/lib/services/hris-assets";
import { Card, CardTitle, Pill, fmtDate, primaryButton, type Tone } from "./ui";

const STATUS_TONE: Record<AssetStatus, Tone> = { available: "green", assigned: "blue", repair: "amber", lost: "rose", retired: "slate" };

export function AssetStatusPill({ status }: { status: string }) {
  const s = status as AssetStatus;
  return (
    <Pill tone={STATUS_TONE[s] ?? "slate"} dot>
      {ASSET_STATUS_LABEL[s] ?? status}
    </Pill>
  );
}

export function LetterPill({ letter }: { letter: { status: string } | null }) {
  if (!letter) return <span className="text-[11px] text-slate-400">No letter</span>;
  return letter.status === "signed" ? <Pill tone="green">Signed</Pill> : <Pill tone="amber">Awaiting signature</Pill>;
}

type AssetValues = {
  name?: string;
  category?: string | null;
  serial?: string | null;
  condition?: string;
  purchaseDate?: string | null;
  cost?: string | null;
  supplier?: string | null;
  warrantyExpiry?: string | null;
  notes?: string | null;
};

/** The asset's details (not who holds it: that's Give / Take back). */
export function AssetFields({ a = {} }: { a?: AssetValues }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField name="name" label="Asset name" defaultValue={a.name} placeholder="e.g. MacBook Air 13″" required />
        <TextField name="category" label="Category" defaultValue={a.category ?? ""} list="hr-asset-categories" />
        <TextField name="serial" label="Serial / IMEI / number" defaultValue={a.serial ?? ""} />
        <SelectField name="condition" label="Condition" defaultValue={a.condition ?? "good"} options={CONDITIONS.map((c) => ({ value: c, label: CONDITION_LABEL[c] }))} />
        <TextField name="cost" label="Cost" prefix="AED" inputMode="decimal" defaultValue={a.cost ?? ""} />
        <DateField name="purchaseDate" label="Purchase date" defaultValue={a.purchaseDate ?? undefined} />
        <TextField name="supplier" label="Supplier" defaultValue={a.supplier ?? ""} />
        <DateField name="warrantyExpiry" label="Warranty until" defaultValue={a.warrantyExpiry ?? undefined} />
      </div>
      <TextAreaField name="notes" label="Notes" defaultValue={a.notes ?? ""} rows={2} />
      <FileField name="photo" label="Photo or receipt" accept=".png,.jpg,.jpeg,.webp" hint="A picture, up to 5 MB." />
      <datalist id="hr-asset-categories">
        {ASSET_CATEGORIES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </>
  );
}

/** Profile card: what the person holds, with each handover letter. Warns if they've left and still hold any. */
export async function AssetsCard({ viewer, employeeId, terminated }: { viewer: HrViewer; employeeId: string; terminated: boolean }) {
  const rows = await assetsHeldBy(viewer, employeeId);
  const manager = hrCan(viewer, "manageAssets");
  if (!rows.length && !manager) return null;
  return (
    <Card className="p-5">
      <CardTitle icon="monitor">Company assets</CardTitle>
      {terminated && rows.length ? (
        <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-[13px] font-medium text-rose-700">
          Left the company but still holds {rows.length} asset{rows.length === 1 ? "" : "s"}. Take {rows.length === 1 ? "it" : "them"} back.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-[13px] text-slate-400">No company assets.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
              <span className="min-w-0">
                {manager ? (
                  <Link href={`/assets/${a.id}`} className="font-semibold text-slate-800 hover:text-blue-700">
                    {a.name}
                  </Link>
                ) : (
                  <span className="font-semibold text-slate-800">{a.name}</span>
                )}
                <span className="block truncate text-[11px] text-slate-400">
                  {[a.category, a.serial ? `S/N ${a.serial}` : null, a.assignedDate ? `since ${fmtDate(a.assignedDate)}` : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              {a.letter ? (
                <Link href={`/letters/${a.letter.id}`} className="shrink-0">
                  <LetterPill letter={a.letter} />
                </Link>
              ) : (
                <LetterPill letter={null} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Dashboard: letters waiting for the signed-in person's signature. */
export async function SignLettersCard({ viewer }: { viewer: HrViewer }) {
  const letters = await myPendingLetters(viewer);
  if (!letters.length) return null;
  return (
    <Card className="border border-amber-200 p-5">
      <CardTitle icon="pencil">Waiting for your signature</CardTitle>
      <ul className="divide-y divide-slate-100">
        {letters.map((l) => {
          const d = l.data as LetterData;
          return (
            <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
              <span>
                <span className="font-semibold text-slate-800">{l.kind === "handover" ? "Asset handover letter" : "Asset return acknowledgment"}</span>
                <span className="block text-[11px] text-slate-400">
                  {d.item} · {d.date}
                </span>
              </span>
              <Link href={`/letters/${l.id}`} className={primaryButton}>
                Read &amp; sign
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
