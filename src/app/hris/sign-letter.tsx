"use client";

import { useState } from "react";
import { signLetterAction } from "@/actions/hris-assets";
import { ActionForm } from "@/components/form";
import { SignaturePad } from "./signature-pad";

/** Sign a letter with the saved signature or by drawing one. */
export function SignLetter({ id, hasSaved }: { id: string; hasSaved: boolean }) {
  const [mode, setMode] = useState<"saved" | "drawn">(hasSaved ? "saved" : "drawn");
  const tab = (on: boolean) => `rounded-lg px-3 py-1.5 text-[13px] font-medium ${on ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`;
  return (
    <div className="space-y-3">
      {hasSaved ? (
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          <button type="button" className={tab(mode === "saved")} onClick={() => setMode("saved")}>
            My saved signature
          </button>
          <button type="button" className={tab(mode === "drawn")} onClick={() => setMode("drawn")}>
            Draw it
          </button>
        </div>
      ) : null}
      <ActionForm action={signLetterAction} submitLabel="Confirm & sign" successMessage="Signed. Thank you." key={mode}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="mode" value={mode} />
        {mode === "saved" ? (
          <p className="text-[13px] text-slate-600">Your saved signature will be placed on the letter with today&apos;s date and time.</p>
        ) : (
          <SignaturePad />
        )}
        <p className="text-[11px] text-slate-400">By signing you agree to the letter above, including the electronic signature clause.</p>
      </ActionForm>
    </div>
  );
}
