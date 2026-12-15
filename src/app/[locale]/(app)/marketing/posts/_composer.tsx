"use client";

import { useEffect, useState } from "react";
import { ActionForm, FieldGrid, SelectField, TextAreaField, TextField, useFormState } from "@/components/form";
import { Icon } from "@/components/icons";
import { buttonClass, cn } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { useI18n } from "@/i18n/client";
import type { FormActionFn } from "@/lib/action-state";

type Platform = "instagram" | "facebook";

export type ComposerInitial = {
  title?: string;
  caption?: string;
  hashtags?: string[];
  platforms?: Platform[];
  campaignId?: string | null;
  scheduledAt?: string;
  /** Media already stored on the post (edit mode). */
  media?: { id: string; kind: string; description: string | null }[];
};

function hashtagList(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, "").trim())
    .filter(Boolean)
    .map((t) => `#${t}`);
}

/** Post composer with a live Instagram / Facebook preview. Used to create and to edit posts. */
export function PostComposer({
  action,
  mode,
  locale,
  postId,
  campaigns,
  initial = {},
}: {
  action: FormActionFn;
  mode: "create" | "edit";
  locale: string;
  postId?: string;
  campaigns: { id: string; reference: string; name: string }[];
  initial?: ComposerInitial;
}) {
  const { m } = useI18n();
  const mk = m.marketing;
  const t = mk.posts;
  const [caption, setCaption] = useState(initial.caption ?? "");
  const [hashtags, setHashtags] = useState((initial.hashtags ?? []).map((h) => `#${h}`).join(" "));
  const [platforms, setPlatforms] = useState<Platform[]>(initial.platforms ?? ["instagram", "facebook"]);
  const [placeholders, setPlaceholders] = useState<string[]>([]);
  const [files, setFiles] = useState<{ name: string; url: string }[]>([]);
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), [files]);

  const stored = initial.media ?? [];
  const previewMedia = [
      ...stored.map((s) => (s.kind === "image" ? { kind: "image" as const, src: `/api/marketing-media/${s.id}`, label: s.description ?? "" } : { kind: "placeholder" as const, label: s.description ?? "" })),
      ...files.map((f) => ({ kind: "image" as const, src: f.url, label: f.name })),
      ...placeholders.filter((p) => p.trim()).map((p) => ({ kind: "placeholder" as const, label: p })),
  ];
  const tags = hashtagList(hashtags);
  const hasImage = previewMedia.some((p) => p.kind === "image");
  const toggle = (p: Platform) => setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  return (
    <div className="@container">
    <div className="grid gap-4 @4xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 rounded-xl border border-zinc-200 bg-white p-4">
        <ActionForm action={action} submitLabel={mode === "edit" ? mk.leads.save : undefined} successMessage={mode === "edit" ? m.common.saved : undefined}>
          {postId ? <input type="hidden" name="postId" value={postId} /> : null}
          <input type="hidden" name="locale" value={locale} />
          <FieldGrid cols={2}>
            <TextField name="title" label={t.title} hint={t.titleHint} required maxLength={200} defaultValue={initial.title ?? ""} />
            <SelectField
              name="campaignId"
              label={t.campaign}
              placeholder={t.noCampaign}
              defaultValue={initial.campaignId ?? ""}
              options={campaigns.map((c) => ({ value: c.id, label: `${c.reference} · ${c.name}` }))}
            />
          </FieldGrid>

          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-zinc-700">{t.platforms}</legend>
            <div className="flex flex-wrap gap-2">
              {(["instagram", "facebook"] as const).map((p) => (
                <label
                  key={p}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm",
                    platforms.includes(p) ? "border-zinc-900 bg-zinc-50 text-zinc-900" : "border-zinc-300 text-zinc-600",
                  )}
                >
                  <input type="checkbox" name="platforms" value={p} checked={platforms.includes(p)} onChange={() => toggle(p)} className="size-4" />
                  <Icon name={p} className="size-4" />
                  {mk.platform[p]}
                </label>
              ))}
            </div>
            <PlatformError />
          </fieldset>

          <div>
            <TextAreaField name="caption" label={t.caption} rows={6} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} dir="auto" />
            <p className={cn("mt-1 text-end text-xs", caption.length > 2100 ? "text-rose-600" : "text-zinc-500")}>{fmt(t.captionCount, { n: caption.length })}</p>
          </div>
          <TextField name="hashtags" label={t.hashtags} hint={t.hashtagsHint} value={hashtags} onChange={(e) => setHashtags(e.target.value)} dir="ltr" placeholder="#DubaiRealEstate #DubaiMarina" />

          <fieldset className="space-y-3">
            <legend className="mb-1.5 text-sm font-medium text-zinc-700">{t.media}</legend>
            <label className="block">
              <span className="text-xs text-zinc-500">{t.uploadHint}</span>
              <input
                type="file"
                name="images"
                multiple
                accept="image/jpeg,image/png,image/webp"
                className="mt-1 block w-full text-sm text-zinc-700 file:me-3 file:rounded-md file:border file:border-zinc-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-zinc-50"
                onChange={(e) => {
                  files.forEach((f) => URL.revokeObjectURL(f.url));
                  setFiles(Array.from(e.target.files ?? []).map((f) => ({ name: f.name, url: URL.createObjectURL(f) })));
                }}
              />
            </label>
            <div className="space-y-2">
              {placeholders.map((p, i) => (
                <div key={i} className="flex items-end gap-2">
                  <TextField
                    name="placeholders"
                    label={`${t.placeholderLabel} ${i + 1}`}
                    fieldClassName="flex-1"
                    placeholder={t.placeholderHint}
                    value={p}
                    onChange={(e) => setPlaceholders((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))}
                  />
                  <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setPlaceholders((cur) => cur.filter((_, j) => j !== i))}>
                    {t.removePlaceholder}
                  </button>
                </div>
              ))}
              <button type="button" className={buttonClass("secondary", "sm")} onClick={() => setPlaceholders((cur) => [...cur, ""])}>
                {t.addPlaceholder}
              </button>
            </div>
          </fieldset>

          <TextField name="scheduledAt" label={t.scheduledAt} hint={t.scheduledAtHint} type="datetime-local" defaultValue={initial.scheduledAt ?? ""} />

          {mode === "create" ? (
            <>
              <TextAreaField name="note" label={mk.submitNote} rows={2} />
              <div className="flex flex-wrap justify-end gap-2">
                <SubmitButton intent="draft" variant="secondary" label={mk.saveDraft} />
                <SubmitButton intent="submit" variant="primary" label={mk.submitForApproval} />
              </div>
            </>
          ) : null}
        </ActionForm>
      </div>

      <aside className="min-w-0 space-y-4" aria-label={t.preview}>
        {platforms.includes("instagram") ? (
          <div>
            <h2 className="mb-2 text-sm font-semibold text-zinc-900">{t.previewInstagram}</h2>
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
              <PreviewHeader name={t.previewAccount} />
              <MediaBox media={previewMedia} square empty={t.previewNoMedia} />
              <div className="space-y-1 p-3 text-sm">
                <div className="flex gap-3 text-zinc-800" aria-hidden>
                  <span>♡</span>
                  <span>◯</span>
                  <span>➤</span>
                </div>
                <p dir="auto" className="whitespace-pre-line text-zinc-900">
                  <span className="font-semibold">lsre.realestate</span> {caption || <span className="text-zinc-400">{t.caption}</span>}
                </p>
                {tags.length ? <p className="text-blue-800" dir="ltr">{tags.join(" ")}</p> : null}
              </div>
            </div>
            {!hasImage ? <p className="mt-1.5 text-xs text-amber-700">{t.instagramNeedsMedia}</p> : null}
          </div>
        ) : null}
        {platforms.includes("facebook") ? (
          <div>
            <h2 className="mb-2 text-sm font-semibold text-zinc-900">{t.previewFacebook}</h2>
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
              <PreviewHeader name={t.previewAccount} />
              <div className="space-y-1 px-3 pb-3 text-sm">
                <p dir="auto" className="whitespace-pre-line text-zinc-900">{caption || <span className="text-zinc-400">{t.caption}</span>}</p>
                {tags.length ? <p className="text-blue-800" dir="ltr">{tags.join(" ")}</p> : null}
              </div>
              {previewMedia.length ? <MediaBox media={previewMedia} empty={t.previewNoMedia} /> : null}
              <div className="flex justify-around border-t border-zinc-100 py-2 text-xs text-zinc-500" aria-hidden>
                <span>♡</span>
                <span>◯</span>
                <span>➦</span>
              </div>
            </div>
          </div>
        ) : null}
        <p className="text-xs text-zinc-500">{t.previewNote}</p>
      </aside>
    </div>
    </div>
  );
}

function SubmitButton({ intent, variant, label }: { intent: string; variant: "primary" | "secondary"; label: string }) {
  const { pending } = useFormState();
  const { m } = useI18n();
  return (
    <button type="submit" name="intent" value={intent} disabled={pending} className={buttonClass(variant)}>
      {pending ? m.common.saving : label}
    </button>
  );
}

function PlatformError() {
  const { state } = useFormState();
  const { m } = useI18n();
  if (state.status !== "error" || !state.fieldErrors?.platforms) return null;
  return <p className="mt-1 text-xs text-rose-600">{m.validation.required}</p>;
}

function PreviewHeader({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-2 p-3">
      <span className="grid size-8 place-items-center rounded-full bg-zinc-900 text-xs font-semibold text-white">L</span>
      <span className="text-sm font-semibold text-zinc-900">{name}</span>
    </div>
  );
}

function MediaBox({ media, square, empty }: { media: ({ kind: "image"; src: string; label: string } | { kind: "placeholder"; label: string })[]; square?: boolean; empty: string }) {
  const first = media[0];
  return (
    <div className={cn("relative bg-zinc-100", square ? "aspect-square" : "aspect-[4/3]")}>
      {!first ? (
        <div className="grid h-full place-items-center text-sm text-zinc-400">{empty}</div>
      ) : first.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={first.src} alt={first.label} className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full place-items-center border-2 border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500">{first.label}</div>
      )}
      {media.length > 1 ? <span className="absolute end-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">1/{media.length}</span> : null}
    </div>
  );
}
