import { createPostAction } from "@/actions/marketing";
import { LinkButton, NoAccess, PageHeader } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { campaignOptions } from "@/lib/services/marketing/content";
import { PostComposer } from "../_composer";

export default async function NewPostPage() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  if (!can(user, "manageMarketingContent")) return <NoAccess message={m.common.noAccess} />;
  const t = m.marketing.posts;
  const campaigns = await campaignOptions();
  return (
    <>
      <PageHeader
        title={t.newTitle}
        subtitle={t.newSubtitle}
        actions={<LinkButton href={`/${locale}/marketing/planner`} variant="secondary">{m.marketing.nav.planner}</LinkButton>}
      />
      <PostComposer action={createPostAction} mode="create" locale={locale} campaigns={campaigns} />
    </>
  );
}
