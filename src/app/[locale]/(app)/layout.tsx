import { Suspense } from "react";
import { SavedToast } from "@/components/drawer";
import { MobileTabs } from "@/components/mobile-tabs";
import { ServiceWorker } from "@/components/service-worker";
import { SidebarNav, TopBar, type NavItem } from "@/components/sidebar-nav";
import { directorQueueNav, unreadChats } from "@/lib/services/social-funnel";
import { can, MARKETING_ADMIN_ONLY } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { getI18n } from "@/i18n/server";
import { unreadCount } from "@/lib/notifications";
import { countToDecide } from "@/lib/services/approvals";
import { countMarketingToDecide } from "@/lib/services/marketing/approvals";
import { canViewContent } from "@/lib/services/marketing/content";
import { unreadConversations } from "@/lib/services/marketing/inbox";

export default function AppLayout({ children, drawer }: { children: React.ReactNode; drawer: React.ReactNode }) {
  return (
    <div className="lg:flex">
      <Suspense fallback={<aside className="hidden h-screen w-60 shrink-0 bg-brand-700 lg:block" />}>
        <Sidebar />
      </Suspense>
      <div className="min-w-0 flex-1">
        <Suspense fallback={<div className="hidden h-14 border-b border-zinc-200 lg:block" />}>
          <Top />
        </Suspense>
        <main className="mx-auto w-full max-w-[100rem] min-w-0 p-4 pb-24 sm:p-6 sm:pb-24 lg:px-8 lg:pb-8">{children}</main>
      </div>
      <Suspense fallback={null}>
        <Tabs />
      </Suspense>
      {/* A form opened over a list ("New contact" and the like) slides in here. */}
      {drawer}
      <SavedToast />
      <ServiceWorker />
    </div>
  );
}

async function Top() {
  const user = await requireUser();
  return <TopBar unread={await unreadCount(user.id)} canSearch={can(user, "manageContacts")} />;
}

async function Sidebar() {
  const user = await requireUser();
  const { locale, m } = await getI18n();
  const base = `/${locale}`;
  const [toDecide, unread, socialUnread, marketingToDecide, queue, waUnread] = await Promise.all([
    countToDecide(user),
    unreadCount(user.id),
    unreadConversations(user),
    countMarketingToDecide(user),
    directorQueueNav(user),
    can(user, "manageLeads") ? unreadChats(user) : 0,
  ]);
  const work = m.nav.workspace;
  const crm = m.nav.crm;
  const all: (NavItem & { show: boolean })[] = [
    { href: base, label: m.nav.dashboard, icon: "dashboard", section: work, show: true },
    { href: `${base}/today`, label: m.nav.today, icon: "today", section: work, show: can(user, "manageLeads") },
    { href: `${base}/notifications`, label: m.nav.notifications, icon: "bell", section: work, count: unread, show: true },
    { href: `${base}/leads`, label: m.nav.leads, icon: "leads", section: crm, show: can(user, "manageLeads") },
    { href: `${base}/to-assign`, label: m.social.queueNav, icon: "hand", section: crm, count: queue.count, show: queue.visible },
    { href: `${base}/whatsapp`, label: m.social.chatNav, icon: "whatsapp", section: crm, count: waUnread, show: can(user, "manageLeads") },
    { href: `${base}/calls`, label: m.calls.nav, icon: "phone", section: crm, show: can(user, "manageLeads") },
    { href: `${base}/contacts`, label: m.nav.contacts, icon: "contacts", section: crm, show: can(user, "manageContacts") },
    { href: `${base}/deals`, label: m.nav.deals, icon: "deals", section: crm, show: can(user, "manageDeals") || can(user, "manageCommissions") },
    { href: `${base}/listings`, label: m.nav.listings, icon: "listings", section: crm, show: true },
    { href: `${base}/projects`, label: m.nav.projects, icon: "projects", section: crm, show: true },
    { href: `${base}/developers`, label: m.nav.developers, icon: "developers", section: crm, show: true },
    ...marketingItems(),
    { href: `${base}/approvals`, label: m.nav.approvals, icon: "approvals", section: m.nav.office, count: toDecide, show: true },
    { href: `${base}/payouts`, label: m.nav.payouts, icon: "payouts", section: m.nav.office, show: can(user, "managePayouts") || can(user, "approvePayouts") },
    { href: `${base}/reports`, label: m.nav.reports, icon: "reports", section: m.nav.office, show: can(user, "viewReports") },
    { href: `${base}/analytics`, label: m.nav.analytics, icon: "analytics", section: m.nav.office, show: can(user, "viewAnalytics") },
    { href: `${base}/exports`, label: m.nav.exports, icon: "exports", section: m.nav.office, show: can(user, "requestExport") },
    // Everyone has the HRIS (own leave, attendance, payslips), on its own address, signed in with this account.
    { href: "/api/hris/sso", label: m.nav.hris, icon: "users", section: m.nav.office, show: true, external: true },
    { href: `${base}/admin/users`, label: m.nav.users, icon: "users", section: m.nav.admin, show: can(user, "manageUsers") },
    { href: `${base}/admin/teams`, label: m.nav.teams, icon: "teams", section: m.nav.admin, show: can(user, "manageUsers") },
    { href: `${base}/admin/fee-rules`, label: m.nav.feeRules, icon: "settings", section: m.nav.admin, show: can(user, "manageSettings") },
    { href: `${base}/admin/meta`, label: m.meta.nav, icon: "facebook", section: m.nav.admin, show: can(user, "manageSettings") },
    { href: `${base}/admin/phones`, label: m.phones.nav, icon: "phone", section: m.nav.admin, show: can(user, "manageSettings") },
    { href: `${base}/admin/audit`, label: m.nav.auditLog, icon: "audit", section: m.nav.admin, show: can(user, "viewAuditLog") },
  ];
  const items: NavItem[] = all.filter((i) => i.show);

  function marketingItems(): (NavItem & { show: boolean })[] {
    const mk = m.marketing;
    const section = mk.section;
    const content = canViewContent(user);
    // The Marketing Center is admin-only for now (see MARKETING_ADMIN_ONLY).
    if (MARKETING_ADMIN_ONLY && user.role !== "admin") return [];
    return [
      { href: `${base}/marketing`, label: mk.nav.overview, icon: "megaphone", section, show: can(user, "viewMarketing") },
      { href: `${base}/marketing/inbox`, label: mk.nav.inbox, icon: "inbox", section, count: socialUnread, show: can(user, "viewMarketing") },
      { href: `${base}/marketing/leads`, label: mk.nav.leads, icon: "target", section, show: can(user, "viewMarketing") },
      { href: `${base}/marketing/planner`, label: mk.nav.planner, icon: "calendar", section, show: content },
      { href: `${base}/marketing/posts/new`, match: `${base}/marketing/posts`, label: mk.nav.composer, icon: "pen", section, show: can(user, "manageMarketingContent") },
      { href: `${base}/marketing/campaigns`, label: mk.nav.campaigns, icon: "source", section, show: content },
      { href: `${base}/marketing/analytics`, label: mk.nav.analytics, icon: "analytics", section, show: can(user, "viewMarketingAnalytics") },
      { href: `${base}/marketing/approvals`, label: mk.nav.approvals, icon: "approvals", section, count: marketingToDecide, show: content },
      { href: `${base}/marketing/settings`, label: mk.nav.settings, icon: "settings", section, show: can(user, "manageMarketingSettings") },
    ];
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
