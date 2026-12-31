import { addDocumentAction, deleteDocumentAction, removeSignatureAction, saveSignatureAction, updateDocumentAction } from "@/actions/hris-documents";
import { ActionForm, DateField, FileField, TextField } from "@/components/form";
import type { HrViewer } from "@/lib/hris/access";
import { ACCEPT, DOC_CATEGORIES, SIGNATURE_TERMS, daysUntil, expiryState } from "@/lib/hris/documents";
import { hrCan } from "@/lib/hris/rules";
import { listDocuments, signatureInfo } from "@/lib/services/hris-documents";
import { dubaiToday } from "./calendar";
import { HrDrawer } from "./hr-drawer";
import { HrIcon } from "./icons";
import { SignaturePad } from "./signature-pad";
import { Card, CardTitle, Pill, fmtDate } from "./ui";

export function ExpiryPill({ date, today }: { date: string | null; today: string }) {
  const state = expiryState(date, today);
  if (!date || !state) return null;
  const d = daysUntil(date, today);
  if (state === "expired") return <Pill tone="rose">Expired {fmtDate(date)}</Pill>;
  if (state === "soon") return <Pill tone="amber">{d === 0 ? "Expires today" : `Expires in ${d} day${d === 1 ? "" : "s"}`}</Pill>;
  return <span className="text-[11px] text-slate-400">Expires {fmtDate(date)}</span>;
}

const size = (n: number | string) => {
  const b = Number(n);
  return b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
};

/** The documents on a staff record: open, and for HR rename, set expiry or remove; anyone reaching it can add. */
export async function DocumentsCard({ viewer, employeeId }: { viewer: HrViewer; employeeId: string }) {
  const docs = await listDocuments(viewer, employeeId);
  const hr = hrCan(viewer, "manageEmployees");
  const today = dubaiToday();
  return (
    <Card className="p-5 xl:col-span-2">
      <CardTitle
        icon="id"
        aside={
          <HrDrawer label="Add document" icon={<HrIcon name="plus" className="size-4" />} description="PDF, Word or a picture, up to 15 MB. Passports, visas, Emirates ID and labour cards are stored encrypted (up to 4 MB)." size="md">
            <ActionForm action={addDocumentAction} submitLabel="Upload" pendingLabel="Uploading…" successMessage="Document added">
              <input type="hidden" name="employeeId" value={employeeId} />
              <TextField name="category" label="Category" placeholder="e.g. Passport" list="hr-doc-categories" required />
              <TextField name="name" label="Name" placeholder="e.g. Passport (2024–2034)" required />
              <DateField name="expiryDate" label="Expiry date (if any)" />
              <FileField name="file" label="File" accept={ACCEPT} required />
              <DocCategories />
            </ActionForm>
          </HrDrawer>
        }
      >
        Documents ({docs.length})
      </CardTitle>
      {docs.length === 0 ? (
        <p className="text-[13px] text-slate-400">No documents yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {docs.map((d) => (
            <li key={d.id} className="py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a href={`/document/${d.id}`} target="_blank" className="flex min-w-0 items-center gap-3 rounded-lg hover:text-blue-700">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-50 text-[10px] font-bold text-slate-500 uppercase">{d.fileName.split(".").pop()?.slice(0, 4)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-slate-800">{d.name}</span>
                    <span className="block truncate text-[11px] text-slate-400">
                      {d.category} · {size(d.sizeBytes)} · added {fmtDate(d.createdAt.toISOString().slice(0, 10))}
                      {d.uploadedByName ? ` by ${d.uploadedByName}` : ""}
                      {d.encrypted ? " · stored encrypted" : ""}
                    </span>
                  </span>
                </a>
                <span className="flex items-center gap-2">
                  <ExpiryPill date={d.expiryDate} today={today} />
                  <a href={`/document/${d.id}?download=1`} title="Download" className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-50 hover:text-slate-700">
                    <HrIcon name="arrowLeft" className="size-4 -rotate-90" />
                  </a>
                  {hr ? (
                    <ActionForm action={deleteDocumentAction} submitLabel="Remove" submitVariant="ghost" submitIcon={<HrIcon name="trash" className="size-4" />} confirm={`Remove "${d.name}"? The file is deleted.`}>
                      <input type="hidden" name="id" value={d.id} />
                    </ActionForm>
                  ) : null}
                </span>
              </div>
              {hr ? (
                <div className="mt-1 ml-12">
                  <HrDrawer label="Edit details" look="quiet" title={`Edit ${d.name}`} size="md">
                    <ActionForm action={updateDocumentAction} submitLabel="Save">
                      <input type="hidden" name="id" value={d.id} />
                      <TextField name="name" label="Name" defaultValue={d.name} required />
                      <TextField name="category" label="Category" defaultValue={d.category} list="hr-doc-categories" required />
                      <DateField name="expiryDate" label="Expiry date" defaultValue={d.expiryDate ?? undefined} />
                      <DocCategories />
                    </ActionForm>
                  </HrDrawer>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The signed-in person's saved signature, used to sign HRIS documents in one tap. HR sees only whether one is saved. */
export async function SignatureCard({ viewer, employeeId, own }: { viewer: HrViewer; employeeId: string; own: boolean }) {
  const info = await signatureInfo(viewer, employeeId);
  return (
    <Card className="p-5">
      <CardTitle icon="pencil">Digital Signature</CardTitle>
      {info.saved ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/signature/${employeeId}`} alt="Saved signature" className="h-24 w-full rounded-xl border border-slate-100 bg-white object-contain p-2" />
          <p className="mt-2 text-[12px] text-slate-500">
            Saved and agreed {info.consentAt?.toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}.
            {own ? " You can sign HRIS documents with it in one tap." : ""}
          </p>
          {own ? (
            <ActionForm
              action={removeSignatureAction}
              submitLabel="Remove signature"
              submitVariant="ghost"
              confirm="Remove your saved signature? Documents you already signed aren't affected; new ones will need you to sign by hand."
              className="mt-2"
            />
          ) : null}
        </>
      ) : own ? (
        <>
          <p className="mb-3 text-[12px] text-slate-500">Draw your signature once to sign HRIS documents (asset handovers, letters) in one tap.</p>
          <HrDrawer label="Draw my signature" look="primary" icon={<HrIcon name="pencil" className="size-4" />} title="Your digital signature" size="md">
            <ActionForm action={saveSignatureAction} submitLabel="Save signature" successMessage="Signature saved">
              <SignaturePad />
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                <p className="font-medium text-slate-600">What you agree to</p>
                <ol className="mt-2 list-decimal space-y-1 pl-4">
                  {SIGNATURE_TERMS.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ol>
              </div>
              <label className="flex items-start gap-2 text-[12px] text-slate-600">
                <input type="checkbox" name="consent" className="mt-0.5" />
                <span>I adopt this as my electronic signature and agree to the terms above.</span>
              </label>
            </ActionForm>
          </HrDrawer>
        </>
      ) : (
        <p className="text-[13px] text-slate-400">No saved signature.</p>
      )}
    </Card>
  );
}

function DocCategories() {
  return (
    <datalist id="hr-doc-categories">
      {DOC_CATEGORIES.map((c) => (
        <option key={c} value={c} />
      ))}
    </datalist>
  );
}
