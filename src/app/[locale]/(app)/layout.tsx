import { Suspense } from "react";
import { MobileTabs } from "@/components/mobile-tabs";
import { ServiceWorker } from "@/components/service-worker";
import { SidebarNav, type NavItem } from "@/components/sidebar-nav";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { getI18n } from "@/i18n/server";
import { unreadCount } from "@/lib/notifications";
import { countToDecide } from "@/lib/services/approvals";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="lg:flex">
      <Suspense fallback={<aside className="hidden h-screen w-64 shrink-0 border-e border-slate-200 bg-white lg:block" />}>
        <Sidebar />
      </Suspense>
      <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:pb-6">{children}</main>
      <Suspense fallback={null}>
        <Tabs />
      </Suspense>
      <ServiceWorker />
    </div>
  );
}

async function Sidebar() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const base = `/${locale}`;
  const items: NavItem[] = [
    { href: base, label: m.nav.dashboard },
    { href: `${base}/today`, label: m.nav.today },
    { href: `${base}/leads`, label: m.nav.leads },
    { href: `${base}/contacts`, label: m.nav.contacts },
    { href: `${base}/deals`, label: m.nav.deals },
    { href: `${base}/listings`, label: m.nav.listings },
    { href: `${base}/projects`, label: m.nav.projects },
    { href: `${base}/developers`, label: m.nav.developers },
  ].filter((item) => {
    if (item.href.endsWith("/leads") || item.href.endsWith("/today")) return can(user, "manageLeads");
    if (item.href.endsWith("/contacts")) return can(user, "manageContacts");
    if (item.href.endsWith("/deals")) return can(user, "manageDeals") || can(user, "manageCommissions");
    return true;
  });
  const [toDecide, unread] = await Promise.all([countToDecide(user), unreadCount(user.id)]);
  items.splice(can(user, "manageLeads") ? 2 : 1, 0, {
    href: `${base}/notifications`,
    label: unread > 0 ? `${m.nav.notifications} (${unread})` : m.nav.notifications,
  });
  items.push({ href: `${base}/approvals`, label: toDecide > 0 ? `${m.nav.approvals} (${toDecide})` : m.nav.approvals, section: m.nav.office });
  if (can(user, "managePayouts") || can(user, "approvePayouts")) {
    items.push({ href: `${base}/payouts`, label: m.nav.payouts, section: m.nav.office });
  }
  if (can(user, "viewReports")) {
    items.push({ href: `${base}/reports`, label: m.nav.reports, section: m.nav.office });
  }
  if (can(user, "viewAnalytics")) {
    items.push({ href: `${base}/analytics`, label: m.nav.analytics, section: m.nav.office });
  }
  if (can(user, "requestExport")) {
    items.push({ href: `${base}/exports`, label: m.nav.exports, section: m.nav.office });
  }
  if (can(user, "manageUsers")) {
    items.push({ href: `${base}/admin/users`, label: m.nav.users, section: m.nav.admin });
    items.push({ href: `${base}/admin/teams`, label: m.nav.teams, section: m.nav.admin });
  }
  if (can(user, "manageSettings")) {
    items.push({ href: `${base}/admin/fee-rules`, label: m.nav.feeRules, section: m.nav.admin });
  }
  if (can(user, "viewAuditLog")) {
    items.push({ href: `${base}/admin/audit`, label: m.nav.auditLog, section: m.nav.admin });
  }
  return <SidebarNav items={items} userName={user.fullName} roleLabel={m.enums.userRole[user.role]} unread={unread} />;
}

/** Phone tab bar for people who work leads; everyone else uses the menu. */
async function Tabs() {
  const user = await requireUser();
  if (!can(user, "manageLeads")) return null;
  const { locale, m } = await getI18n();
  const base = `/${locale}`;
  return (
    <MobileTabs
      items={[
        { href: `${base}/today`, label: m.nav.today },
        { href: `${base}/leads`, label: m.nav.leads },
        { href: `${base}/contacts`, label: m.nav.contacts },
        { href: `${base}/deals`, label: m.nav.deals },
      ]}
    />
  );
}
