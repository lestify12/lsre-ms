import { Suspense, type ReactNode } from "react";
import { hrisSignOut } from "@/actions/hris-auth";
import { requireHrViewer } from "@/lib/hris/access";
import { HR_ROLE_LABEL, PAYROLL_ON, hrCan } from "@/lib/hris/rules";
import { pendingLeaveCount } from "@/lib/services/hris-leave";
import { expiringCount } from "@/lib/services/hris-documents";
import { dubaiToday } from "../calendar";
import { HrIcon } from "../icons";
import { HrShell, type HrNavGroup } from "../shell";
import { initials } from "../ui";

/** Page titles in the top bar, by address. */
const TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/me": "My Profile",
  "/employees": "Employees",
  "/employees/new": "New Employee",
  "/holidays": "Holidays / Events",
  "/requests": "Requests",
  "/attendance": "Attendance",
  "/team-attendance": "Team Attendance",
  "/payroll": "Payroll",
  "/documents": "Documents",
  "/assets": "Company Assets",
  "/payslips": "Payslips",
  "/approvals": "Approvals",
  "/settings": "Settings",
};

export default function HrisAppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Frame>{children}</Frame>
    </Suspense>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex h-screen">
      <div className="hidden w-64 border-r border-slate-100 bg-white lg:block" />
      <div className="flex-1">
        <div className="h-16 border-b border-slate-100 bg-white" />
        <div className="grid gap-4 p-6 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="hr-card h-24 animate-pulse" />
          ))}
        </div>
      </div>
    </div>
  );
}

async function Frame({ children }: { children: ReactNode }) {
  const viewer = await requireHrViewer();
  const groups: HrNavGroup[] = [
    {
      label: "Main",
      items: [
        { href: "/", label: "Dashboard", icon: "dashboard" },
        { href: "/requests", label: "Requests", icon: "requests" },
        { href: "/attendance", label: "Attendance", icon: "clock" },
        ...(PAYROLL_ON && viewer.employeeId ? [{ href: "/payslips", label: "Payslips", icon: "receipt" as const }] : []),
      ],
    },
  ];
  if (hrCan(viewer, "seeEmployees")) {
    const pending = await pendingLeaveCount();
    groups.push({
      label: "HR Tools",
      items: [
        { href: "/employees", label: "Employees", icon: "users" },
        { href: "/team-attendance", label: "Team Attendance", icon: "teamCalendar" },
        ...(hrCan(viewer, "manageEmployees") ? [{ href: "/documents", label: "Documents", icon: "id" as const, badge: (await expiringCount(dubaiToday())) || undefined }] : []),
        ...(hrCan(viewer, "manageAssets") ? [{ href: "/assets", label: "Assets", icon: "monitor" as const }] : []),
        { href: "/approvals", label: "Approvals", icon: "approvals", badge: hrCan(viewer, "approveLeave") ? pending : undefined },
        { href: "/holidays", label: "Holidays / Events", icon: "party" },
      ],
    });
  }
  if (PAYROLL_ON && hrCan(viewer, "seePayroll")) groups.push({ label: "Finance", items: [{ href: "/payroll", label: "Payroll", icon: "wallet" }] });
  if (hrCan(viewer, "manageAccounts")) groups.push({ label: "Admin", items: [{ href: "/settings", label: "Settings", icon: "settings" }] });

  const signOut = (
    <form action={hrisSignOut}>
      <button type="submit" className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13px] text-slate-600 transition hover:bg-slate-50 hover:text-slate-900">
        <HrIcon name="logout" className="size-[1.1rem] text-slate-400" />
        Logout
      </button>
    </form>
  );
  const bell = (
    <span className="relative grid size-9 place-items-center rounded-xl text-slate-500" title="Notifications">
      <HrIcon name="bell" />
    </span>
  );
  const [first, ...rest] = viewer.fullName.split(/\s+/);
  return (
    <HrShell
      groups={groups}
      title={TITLES}
      bell={bell}
      signOut={signOut}
      user={{ name: viewer.fullName, role: HR_ROLE_LABEL[viewer.hrRole], initials: initials(first ?? "", rest.at(-1)), color: viewer.avatarColor, profileHref: "/me" }}
    >
      {children}
    </HrShell>
  );
}
