import Link from "next/link";
import type { ReactNode } from "react";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, FormActions, TextAreaField, TextField } from "@/components/form";
import { Icon } from "@/components/icons";
import { Alert, Badge, buttonClass, Card, cn } from "@/components/ui";
import type { getI18n } from "@/i18n/server";
import type { FormActionFn } from "@/lib/action-state";
import type { SocialPlatform } from "@/lib/db-types";
import { formatDateTime } from "@/lib/format";

export type Messages = Awaited<ReturnType<typeof getI18n>>["m"];
type Locale = Awaited<ReturnType<typeof getI18n>>["locale"];

/** Platform glyph and name. */
export function PlatformTag({ platform: raw, m, iconOnly }: { platform: SocialPlatform | "manual" | (string & {}); m: Messages; iconOnly?: boolean }) {
  const platform = (["instagram", "facebook", "whatsapp"].includes(raw) ? raw : "manual") as SocialPlatform | "manual";
  const label = m.marketing.platform[platform];
  return (
    <span className="inline-flex items-center gap-1 text-xs text-zinc-600" title={label}>
      {platform === "manual" ? <Icon name="pen" className="size-3.5" /> : <Icon name={platform} className="size-3.5" />}
      {iconOnly ? <span className="sr-only">{label}</span> : label}
    </span>
  );
}

export function DemoBadge({ m }: { m: Messages }) {
  return <Badge tone="gray">{m.marketing.demoData}</Badge>;
}

export function DemoBanner({ m, children }: { m: Messages; children?: ReactNode }) {
  return (
    <div className="mb-4">
      <Alert tone="blue">{children ?? m.marketing.demoBanner}</Alert>
    </div>
  );
}

/** Segmented links (same look as the board pages). */
export function Tabs({ items, label }: { items: { href: string; label: ReactNode; active: boolean; count?: number }[]; label: string }) {
  return (
    <nav aria-label={label} className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 text-sm">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.active ? "page" : undefined}
          className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium", i.active ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900")}
        >
          {i.label}
          {i.count !== undefined ? <span className="text-xs text-zinc-400 tabular-nums">{i.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function activityText(m: Messages, action: string) {
  return m.marketing.activity[action] ?? action.replaceAll("_", " ");
}

export function ActivityList({
  items,
  m,
  locale,
}: {
  items: { id: string; action: string; createdAt: Date | string; actorName: string | null; details?: unknown }[];
  m: Messages;
  locale: Locale;
}) {
  if (items.length === 0) return <p className="text-sm text-zinc-500">{m.marketing.noHistory}</p>;
  return (
    <ol className="space-y-2.5">
      {items.map((a) => {
        const details = (a.details ?? {}) as { to?: string | null; comment?: string | null };
        const extra = details.to ? ` → ${details.to}` : "";
        return (
          <li key={a.id} className="flex gap-2 text-sm">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-zinc-300" aria-hidden />
            <div className="min-w-0">
              <span className="font-medium text-zinc-900">{a.actorName ?? m.marketing.system}</span>{" "}
              <span className="text-zinc-700">
                {activityText(m, a.action)}
                {extra}
              </span>
              {details.comment ? <p className="text-zinc-600">“{details.comment}”</p> : null}
              <div className="text-xs text-zinc-500">{formatDateTime(a.createdAt, locale)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function NotesCard({
  notes,
  m,
  locale,
  addAction,
  removeAction,
  hidden,
  userId,
  canRemoveAny,
}: {
  notes: { id: string; body: string; createdAt: Date | string; createdBy: string; authorName: string }[];
  m: Messages;
  locale: Locale;
  addAction: FormActionFn;
  removeAction: FormActionFn;
  /** Hidden inputs identifying the record. */
  hidden: Record<string, string>;
  userId: string;
  canRemoveAny: boolean;
}) {
  const mk = m.marketing;
  return (
    <Card
      title={mk.notes}
      actions={
        <FormDrawer label={mk.addNote} description={mk.notesHint} size="md">
          <ActionForm action={addAction} submitLabel={mk.addNote}>
            {Object.entries(hidden).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <TextAreaField name="body" label={<span className="sr-only">{mk.addNote}</span>} rows={5} />
          </ActionForm>
        </FormDrawer>
      }
    >
      <p className="text-xs text-zinc-500">{mk.notesHint}</p>
      {notes.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">{mk.noNotes}</p>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-100">
          {notes.map((n) => (
            <li key={n.id} className="py-2.5">
              <p dir="auto" className="text-sm whitespace-pre-line text-zinc-800">{n.body}</p>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-zinc-500">
                <span>
                  {n.authorName} · {formatDateTime(n.createdAt, locale)}
                </span>
                {n.createdBy === userId || canRemoveAny ? (
                  <ActionForm action={removeAction} inline submitLabel={mk.removeNote} submitVariant="ghost" confirm={mk.removeNoteConfirm}>
                    <input type="hidden" name="noteId" value={n.id} />
                  </ActionForm>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function TagsCard({
  tags,
  m,
  action,
  hidden,
}: {
  tags: { id: string; name: string }[];
  m: Messages;
  action: FormActionFn;
  hidden: Record<string, string>;
}) {
  const mk = m.marketing;
  const inputs = Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  return (
    <Card
      title={mk.tags}
      actions={
        <FormDrawer label={mk.addTag} size="md">
          <ActionForm action={action} submitLabel={mk.addTag}>
            {inputs}
            <TextField name="tag" label={<span className="sr-only">{mk.addTag}</span>} placeholder={mk.tagPlaceholder} maxLength={40} />
          </ActionForm>
        </FormDrawer>
      }
    >
      {tags.length === 0 ? (
        <p className="text-sm text-zinc-500">{mk.noTags}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <li key={t.id} className="inline-flex items-center gap-1 rounded-md bg-zinc-100 py-0.5 ps-2 pe-0.5 text-xs text-zinc-700">
              {t.name}
              <ActionForm action={action} inline>
                {inputs}
                <input type="hidden" name="removeTagId" value={t.id} />
                <button type="submit" className="rounded px-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700" aria-label={`${mk.removeNote} ${t.name}`}>
                  ×
                </button>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Period switch shared by the overview and analytics. */
export function PeriodTabs({ base, period, m, extra = "" }: { base: string; period: string; m: Messages; extra?: string }) {
  const periods = ["30d", "90d", "365d"] as const;
  return (
    <Tabs
      label={m.marketing.periodLabel}
      items={periods.map((p) => ({ href: `${base}?period=${p}${extra}`, label: m.marketing.period[p], active: p === period }))}
    />
  );
}

/** "2026-12-14T09:30" in Dubai time, for <input type="datetime-local">. */
export function toDubaiInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = new Date(new Date(value).getTime() + 4 * 3_600_000);
  return d.toISOString().slice(0, 16);
}

type ApprovalRow = {
  id: string;
  kind: string;
  status: "pending" | "approved" | "rejected" | "changes_requested" | "cancelled";
  summary: string | null;
  requestedAt: Date | string;
  decidedAt: Date | string | null;
  decisionComment: string | null;
  requesterName: string;
  deciderName: string | null;
  history: { id: string; action: string; comment: string | null; createdAt: Date | string; actorName: string }[];
};

/** Every approval request of an item with its audit trail. */
export function ApprovalTrail({ approvals, m, locale, empty }: { approvals: ApprovalRow[]; m: Messages; locale: Locale; empty: string }) {
  const a = m.marketing.approvals;
  if (approvals.length === 0) return <p className="text-sm text-zinc-500">{empty}</p>;
  return (
    <ul className="space-y-3">
      {approvals.map((ap) => (
        <li key={ap.id} className="rounded-lg border border-zinc-200 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={ap.status === "approved" ? "green" : ap.status === "pending" ? "amber" : ap.status === "rejected" ? "red" : ap.status === "changes_requested" ? "teal" : "gray"}>
              {m.marketing.enums.approvalStatus[ap.status]}
            </Badge>
            <span className="text-xs text-zinc-500">{m.marketing.enums.approvalKind[ap.kind as "post"] ?? ap.kind}</span>
          </div>
          {ap.summary ? <p className="mt-1 text-sm text-zinc-700">{ap.summary}</p> : null}
          <ol className="mt-2 space-y-1.5 border-s border-zinc-200 ps-3">
            {ap.history.map((h) => (
              <li key={h.id} className="text-xs text-zinc-600">
                <span className="font-medium text-zinc-800">{a.trailAction[h.action] ?? h.action}</span> · {h.actorName} · {formatDateTime(h.createdAt, locale)}
                {h.comment ? <p dir="auto" className="mt-0.5 text-zinc-700">“{h.comment}”</p> : null}
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ul>
  );
}

/** Approve / ask for changes / reject one pending request: a button that opens the decision form in a drawer. */
export function DecisionForm({ approvalId, m, action, title }: { approvalId: string; m: Messages; action: FormActionFn; title?: ReactNode }) {
  const a = m.marketing.approvals;
  return (
    <FormDrawer label={a.decide} title={title ? <>{a.decide} · {title}</> : a.decide} variant="primary" size="md">
      <ActionForm action={action}>
        <input type="hidden" name="approvalId" value={approvalId} />
        <TextAreaField name="comment" label={a.comment} hint={a.commentHint} rows={4} />
        <FormActions>
          <button type="submit" name="decision" value="rejected" className={buttonClass("danger", "md")}>{a.reject}</button>
          <button type="submit" name="decision" value="changes_requested" className={buttonClass("secondary", "md")}>{a.requestChanges}</button>
          <button type="submit" name="decision" value="approved" className={buttonClass("primary", "md")}>{a.approve}</button>
        </FormActions>
      </ActionForm>
    </FormDrawer>
  );
}
