"use client";

import { useState, useTransition } from "react";
import { enrolPhoneAction, type EnrolmentResult } from "@/actions/phones";
import { Alert, buttonClass } from "@/components/ui";
import { useI18n } from "@/i18n/client";

/** Pick an agent, make a one-time QR code, and show it with the steps to scan it. */
export function EnrolPhone({ agents }: { agents: { id: string; name: string }[] }) {
  const { m, locale } = useI18n();
  const t = m.phones;
  const [agent, setAgent] = useState(agents[0]?.id ?? "");
  const [result, setResult] = useState<EnrolmentResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-zinc-700">{t.enrolFor}</span>
          <select value={agent} onChange={(e) => setAgent(e.target.value)} className="h-9 min-w-56 rounded-lg border border-zinc-300 bg-white px-3 text-sm">
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!agent || pending}
          onClick={() => start(async () => setResult(await enrolPhoneAction(agent)))}
          className={buttonClass("primary", "md")}
        >
          {pending ? t.enrolling : t.enrol}
        </button>
      </div>
      {result && !result.ok ? (
        <Alert tone="red">
          {m.errors[result.error as keyof typeof m.errors] ?? m.errors.unexpected}
          {result.detail ? ` (${result.detail})` : ""}
        </Alert>
      ) : null}
      {result?.ok ? (
        <div className="flex flex-wrap items-start gap-6 rounded-xl border border-zinc-200 p-4">
          {/* QR made on the server from Google's enrolment text; plain SVG markup, no scripts. */}
          <div className="size-64 shrink-0 rounded-lg bg-white p-2 ring-1 ring-zinc-200" dangerouslySetInnerHTML={{ __html: result.svg }} />
          <div className="min-w-0 flex-1 space-y-3 text-sm">
            <p className="font-medium text-zinc-900">
              {t.qrFor
                .replace("{name}", result.agentName)
                .replace("{when}", new Date(result.expires).toLocaleString(locale === "ar" ? "ar-AE" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dubai" }))}
            </p>
            <ol className="list-decimal space-y-1.5 ps-5 text-zinc-700">
              {t.qrSteps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        </div>
      ) : null}
    </div>
  );
}
