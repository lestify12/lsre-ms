"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { sendChatTemplateAction } from "@/actions/social";
import { ActionForm, SelectField, TextField } from "@/components/form";

/** Keeps the open chat current: reloads it every few seconds while the tab is visible. */
export function ChatRefresher({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}

export type TemplateOption = { name: string; language: string; body: string; params: number };

/** Choose an approved template and fill in its fields ({{1}}, {{2}}, ...). */
export function TemplateForm({
  conversationId,
  templates,
  defaults,
  labels,
}: {
  conversationId: string;
  templates: TemplateOption[];
  defaults: string[];
  labels: { template: string; choose: string; field: string; send: string };
}) {
  const [key, setKey] = useState(templates.length === 1 ? `${templates[0].name}|${templates[0].language}` : "");
  const tpl = templates.find((t) => `${t.name}|${t.language}` === key);
  return (
    <ActionForm action={sendChatTemplateAction} submitLabel={labels.send} resetOnSuccess>
      <input type="hidden" name="conversationId" value={conversationId} />
      <SelectField
        name="template"
        label={labels.template}
        placeholder={labels.choose}
        value={key}
        onChange={(e) => setKey(e.target.value)}
        options={templates.map((t) => ({ value: `${t.name}|${t.language}`, label: `${t.name} (${t.language})` }))}
      />
      {tpl ? <p className="rounded-md bg-zinc-50 p-2 text-sm whitespace-pre-line text-zinc-700">{tpl.body}</p> : null}
      {tpl
        ? Array.from({ length: Math.min(tpl.params, 5) }, (_, i) => (
            <TextField key={`${key}:${i}`} name={`p${i + 1}`} label={labels.field.replace("{n}", String(i + 1))} defaultValue={defaults[i] ?? ""} />
          ))
        : null}
    </ActionForm>
  );
}
