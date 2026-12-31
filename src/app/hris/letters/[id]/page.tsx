import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteLetterAction, uploadSignedLetterAction } from "@/actions/hris-assets";
import { ActionForm, FileField } from "@/components/form";
import { DomainError } from "@/lib/errors";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { getLetter } from "@/lib/services/hris-assets";
import { HrDrawer } from "../../hr-drawer";
import { HrIcon } from "../../icons";
import { LetterDoc } from "../../letter-doc";
import { PrintButton } from "../../print-button";
import { SignLetter } from "../../sign-letter";

export const metadata = { title: "Letter" };

type Params = Promise<{ id: string }>;

export default function LetterPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <Letter params={params} />
    </Suspense>
  );
}

async function Letter({ params }: { params: Params }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await requireHrViewer();
  let l: Awaited<ReturnType<typeof getLetter>>;
  try {
    l = await getLetter(viewer, id);
  } catch (e) {
    if (e instanceof DomainError) notFound();
    throw e;
  }
  const manager = hrCan(viewer, "manageAssets");
  const back = manager && !l.own && l.assetId ? `/assets/${l.assetId}` : "/";
  return (
    <div className="min-h-full bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 12mm } @media print { .no-print { display: none !important } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-2">
        <Link href={back} className="text-[13px] text-slate-500 hover:text-slate-800">
          ← Back
        </Link>
        <span className="flex items-center gap-3 text-[13px]">
          {l.status === "signed" ? (
            <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700">Signed</span>
          ) : (
            <span className="rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-700">Waiting for signature</span>
          )}
          {l.uploadKey ? (
            <a href={`/letter-file/${l.id}?f=upload`} target="_blank" className="font-semibold text-blue-700 hover:underline">
              Signed paper copy
            </a>
          ) : null}
          <PrintButton />
        </span>
      </div>

      {l.status === "pending" && l.own ? (
        <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-[14px] font-semibold text-slate-900">Read the letter below, then sign it.</p>
          <HrDrawer label="Sign this letter" look="primary" icon={<HrIcon name="pencil" className="size-4" />} description={l.kind === "handover" ? "Company asset handover letter" : "Company asset return acknowledgment"} size="md">
            <SignLetter id={l.id} hasSaved={l.hasSavedSignature} />
          </HrDrawer>
        </div>
      ) : null}

      <LetterDoc kind={l.kind} data={l.data} signatureUrl={l.signatureKey ? `/letter-file/${l.id}?f=signature` : null} signedName={l.signedName} signedAt={l.signedWith === "upload" ? null : l.signedAt} />

      {manager ? (
        <div className="no-print mx-auto mt-4 max-w-[210mm] rounded-2xl bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {l.status === "pending" ? (
              <HrDrawer label="Upload signed paper copy" title="Signed on paper?" description="Upload the signed copy and the letter is marked signed." size="md">
                <ActionForm action={uploadSignedLetterAction} submitLabel="Upload and mark signed" pendingLabel="Uploading…" successMessage="Marked signed">
                  <input type="hidden" name="id" value={l.id} />
                  <FileField name="file" label="Signed copy" accept=".pdf,.png,.jpg,.jpeg,.webp" required hint="PDF or a photo, up to 8 MB." />
                </ActionForm>
              </HrDrawer>
            ) : <span />}
            <ActionForm action={deleteLetterAction} submitLabel="Delete this letter" submitVariant="ghost" confirm="Delete this letter? Its signature or scan is deleted too.">
              <input type="hidden" name="id" value={l.id} />
            </ActionForm>
          </div>
        </div>
      ) : null}
    </div>
  );
}
