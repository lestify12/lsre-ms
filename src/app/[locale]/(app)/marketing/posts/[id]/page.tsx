import { notFound } from "next/navigation";
import { cancelMarketingApprovalAction, decideMarketingApprovalAction, postStepAction, removePostMediaAction, updatePostAction } from "@/actions/marketing";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, TextAreaField, TextField } from "@/components/form";
import { Alert, Badge, Card, DescriptionList, LinkButton, NoAccess, PageHeader } from "@/components/ui";
import { fmt } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { canDecideMarketing } from "@/lib/services/marketing/approvals";
import { marketingSettings } from "@/lib/services/marketing/common";
import { campaignOptions, canViewContent, getPost } from "@/lib/services/marketing/content";
import { postTone } from "@/lib/tones";
import { ActivityList, ApprovalTrail, DecisionForm, PlatformTag, toDubaiInput } from "../../_ui";
import { PostComposer } from "../_composer";

export default async function PostPage({ params }: PageProps<"/[locale]/marketing/posts/[id]">) {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!canViewContent(user)) return <NoAccess message={m.common.noAccess} />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let post;
  try {
    post = await getPost(user, id);
  } catch (err) {
    if (err instanceof DomainError) return <NoAccess message={m.common.noAccess} />;
    throw err;
  }
  if (!post) notFound();
  const mk = m.marketing;
  const t = mk.posts;
  const [settings, campaigns] = await Promise.all([marketingSettings(), post.canEdit ? campaignOptions() : Promise.resolve([])]);
  const pending = post.approvals.find((a) => a.status === "pending");
  const canDecide = pending && pending.requestedBy !== user.id && canDecideMarketing(user, "post", settings?.managersApprovePosts ?? true);
  const hidden = (
    <>
      <input type="hidden" name="postId" value={post.id} />
      <input type="hidden" name="locale" value={locale} />
    </>
  );
  const step = (name: string, label: string, variant: "primary" | "secondary" | "danger" | "ghost" = "secondary", confirm?: string) => (
    <ActionForm action={postStepAction} submitLabel={label} submitVariant={variant} confirm={confirm} className="space-y-2">
      {hidden}
      <input type="hidden" name="step" value={name} />
    </ActionForm>
  );
  const scheduleForm = (label: string) => (
    <FormDrawer label={label} title={`${label} · ${post.title}`} variant="primary" size="md">
      <ActionForm action={postStepAction} submitLabel={label}>
        {hidden}
        <input type="hidden" name="step" value="schedule" />
        <TextField name="at" label={t.scheduleAt} type="datetime-local" required defaultValue={toDubaiInput(post.scheduledAt)} />
      </ActionForm>
    </FormDrawer>
  );
  const images = post.media.filter((md) => md.kind === "image");
  const placeholders = post.media.filter((md) => md.kind === "placeholder");

  return (
    <>
      <PageHeader
        title={post.title}
        subtitle={`${post.platforms.map((p) => mk.platform[p as "instagram"] ?? p).join(" · ")}${post.campaignName ? ` · ${post.campaignName}` : ""}`}
        badges={<Badge tone={postTone(post.status)}>{mk.enums.postStatus[post.status]}</Badge>}
        actions={
          <>
            <LinkButton href={`/${locale}/marketing/planner`} variant="secondary">{mk.nav.planner}</LinkButton>
            {post.canEdit && post.status !== "published" && post.status !== "pending_approval" ? (
              <FormDrawer label={mk.edit} title={`${mk.edit} · ${post.title}`} size="xl" variant="primary">
                <div className="space-y-3">
                {post.status === "approved" || post.status === "scheduled" ? <Alert tone="amber">{t.editWarning}</Alert> : null}
                <PostComposer
                  action={updatePostAction}
                  mode="edit"
                  locale={locale}
                  postId={post.id}
                  campaigns={campaigns}
                  initial={{
                    title: post.title,
                    caption: post.caption,
                    hashtags: post.hashtags,
                    platforms: post.platforms as ("instagram" | "facebook")[],
                    campaignId: post.campaignId,
                    scheduledAt: toDubaiInput(post.scheduledAt),
                    media: post.media,
                  }}
                />
                </div>
              </FormDrawer>
            ) : null}
            {post.canEdit ? step("duplicate", mk.duplicate) : null}
            {post.canEdit && post.status !== "published" ? step("delete", mk.delete, "danger", mk.deleteConfirm) : null}
          </>
        }
      />

      {post.status === "failed" && post.failureReason ? (
        <div className="mb-4">
          <Alert tone="red">
            <strong>{t.failure}:</strong>{" "}
            {post.failureReason
              .split("; ")
              .map((part) => {
                const [platform, code] = part.includes(": ") ? part.split(": ") : ["", part];
                return `${platform ? `${mk.platform[platform as "instagram"] ?? platform}: ` : ""}${t.errors[code] ?? code}`;
              })
              .join(" · ")}
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <Card title={t.preview}>
            {images.length || placeholders.length ? (
              <ul className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {post.media.map((md) => (
                  <li key={md.id} className="group relative overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50">
                    {md.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/marketing-media/${md.id}`} alt={md.description ?? ""} className="aspect-square w-full object-cover" />
                    ) : (
                      <div className="grid aspect-square place-items-center border-2 border-dashed border-zinc-300 p-3 text-center text-xs text-zinc-500">
                        <span>
                          <span className="block font-medium text-zinc-700">{t.placeholderLabel}</span>
                          {md.description}
                        </span>
                      </div>
                    )}
                    {post.canEdit && post.status !== "published" ? (
                      <div className="absolute end-1 top-1">
                        <ActionForm action={removePostMediaAction} inline submitLabel={t.removePlaceholder} submitVariant="secondary" confirm={t.removeMediaConfirm}>
                          <input type="hidden" name="mediaId" value={md.id} />
                        </ActionForm>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-4 text-sm text-zinc-500">{t.previewNoMedia}</p>
            )}
            <p dir="auto" className="text-sm whitespace-pre-line text-zinc-900">{post.caption || "—"}</p>
            {post.hashtags.length ? <p dir="ltr" className="mt-2 text-sm text-blue-800">{post.hashtags.map((h) => `#${h}`).join(" ")}</p> : null}
          </Card>

          <Card title={t.results}>
            {post.schedules.length === 0 ? (
              <p className="text-sm text-zinc-500">{t.notScheduled}</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {post.schedules.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                    <PlatformTag platform={s.platform} m={m} />
                    <span className="text-zinc-700">
                      {s.status === "published"
                        ? t.resultPublished
                        : s.status === "failed"
                          ? fmt(t.resultFailed, { error: t.errors[s.error ?? ""] ?? s.error ?? "" })
                          : s.status === "cancelled"
                            ? t.resultCancelled
                            : t.resultScheduled}
                    </span>
                    <span className="text-xs text-zinc-500">{formatDateTime(s.attemptedAt ?? s.scheduledAt, locale)}</span>
                    {s.simulated ? <Badge tone="gray">{mk.simulated}</Badge> : null}
                  </li>
                ))}
              </ul>
            )}
            {post.schedules.some((s) => s.simulated) ? <p className="mt-2 text-xs text-zinc-500">{mk.simulatedNote}</p> : null}
          </Card>

          <Card title={t.activity}>
            <ActivityList items={post.activity} m={m} locale={locale} />
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card title={t.workflow}>
            <div className="space-y-3">
              {post.status === "pending_approval" ? (
                <>
                  <p className="text-sm text-zinc-600">{t.waiting}</p>
                  {canDecide && pending ? <DecisionForm approvalId={pending.id} m={m} action={decideMarketingApprovalAction} /> : null}
                  {pending && pending.requestedBy === user.id ? (
                    <ActionForm action={cancelMarketingApprovalAction} submitLabel={t.withdraw} submitVariant="secondary" confirm={t.withdrawConfirm}>
                      <input type="hidden" name="approvalId" value={pending.id} />
                    </ActionForm>
                  ) : null}
                </>
              ) : null}
              {post.canEdit && (post.status === "draft" || post.status === "rejected") ? (
                <FormDrawer label={mk.submitForApproval} title={`${mk.submitForApproval} · ${post.title}`} variant="primary" size="md">
                  <ActionForm action={postStepAction} submitLabel={mk.submitForApproval}>
                    {hidden}
                    <input type="hidden" name="step" value="submit" />
                    <TextAreaField name="note" label={mk.submitNote} rows={4} />
                  </ActionForm>
                </FormDrawer>
              ) : null}
              {post.canEdit && post.status === "approved" ? scheduleForm(t.schedule) : null}
              {post.canEdit && post.status === "scheduled" ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {scheduleForm(t.reschedule)}
                  {step("unschedule", t.unschedule)}
                </div>
              ) : null}
              {post.canEdit && (post.status === "approved" || post.status === "scheduled" || post.status === "failed") ? (
                <div className="flex justify-end border-t border-zinc-100 pt-3">{step("publish", t.publishNow, "secondary", t.publishConfirm)}</div>
              ) : null}
              {post.status === "published" ? <p className="text-sm text-zinc-600">{t.resultPublished}</p> : null}
            </div>
          </Card>

          <Card title={mk.leads.details}>
            <DescriptionList
              items={[
                { label: t.author, value: `${post.authorName} · ${formatDateTime(post.createdAt, locale)}` },
                { label: t.approvedBy, value: post.approverName ? `${post.approverName} · ${formatDateTime(post.approvedAt, locale)}` : null },
                { label: t.campaign, value: post.campaignName },
                { label: t.scheduledFor, value: post.scheduledAt ? formatDateTime(post.scheduledAt, locale) : t.notScheduled },
                { label: t.publishedAt, value: post.publishedAt ? formatDateTime(post.publishedAt, locale) : null },
              ]}
            />
          </Card>

          <Card title={t.approvals}>
            <ApprovalTrail approvals={post.approvals} m={m} locale={locale} empty={t.noApprovals} />
          </Card>
        </div>
      </div>
    </>
  );
}
