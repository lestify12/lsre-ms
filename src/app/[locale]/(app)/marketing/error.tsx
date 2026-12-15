"use client";

import { useEffect } from "react";
import { buttonClass } from "@/components/ui";
import { useI18n } from "@/i18n/client";

/** Error boundary for the Marketing Center: the rest of the CRM keeps working. */
export default function MarketingError({ error, retry }: { error: unknown; retry: () => void }) {
  const { m } = useI18n();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="rounded-xl border border-rose-200 bg-white p-6">
      <h1 className="text-lg font-semibold text-zinc-900">{m.marketing.errorTitle}</h1>
      <p className="mt-1 text-sm text-zinc-600">{m.errors.unexpected}</p>
      <button type="button" onClick={() => retry()} className={`${buttonClass("secondary")} mt-4`}>
        {m.marketing.retry}
      </button>
    </div>
  );
}
