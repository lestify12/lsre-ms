import { NoAccess } from "@/components/ui";
import { getI18n } from "@/i18n/server";
import { MARKETING_ADMIN_ONLY } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";

/** The Marketing Center is admin-only for now; see MARKETING_ADMIN_ONLY. */
export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  if (MARKETING_ADMIN_ONLY && user.role !== "admin") {
    const { m } = await getI18n();
    return <NoAccess message={m.common.noAccess} />;
  }
  return children;
}
