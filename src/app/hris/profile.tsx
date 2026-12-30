import Link from "next/link";
import { notFound } from "next/navigation";
import type { HrViewer } from "@/lib/hris/access";
import { hrCan, yearsOfService } from "@/lib/hris/rules";
import { DomainError } from "@/lib/errors";
import { getEmployeeProfile } from "@/lib/services/hris";
import { HrIcon, type HrIconName } from "./icons";
import { Avatar, Card, CardTitle, DeptPill, NoAccess, RolePill, StatusPill, aed, fmtDate, secondaryButton } from "./ui";

/** The profile page, also shown at /me for the signed-in person's own record. */
export async function Profile({ viewer, id }: { viewer: HrViewer; id: string }) {
  let e: Awaited<ReturnType<typeof getEmployeeProfile>>;
  try {
    e = await getEmployeeProfile(viewer, id);
  } catch (err) {
    if (err instanceof DomainError && err.code === "not_found") notFound();
    if (err instanceof DomainError && err.code === "forbidden") return <NoAccess />;
    throw err;
  }
  const gross = e.baseSalary === null ? null : Number(e.baseSalary) + Number(e.housingAllowance) + Number(e.otherAllowance);
  const service = yearsOfService(e.hireDate);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {e.own ? <span /> : (
          <Link href="/employees" className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
            <HrIcon name="arrowLeft" className="size-4" />
            Back to employees
          </Link>
        )}
        {hrCan(viewer, "manageEmployees") ? (
          <Link href={`/employees/${e.id}/edit`} className={secondaryButton}>
            <HrIcon name="pencil" className="size-4" />
            Edit
          </Link>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="space-y-4">
          <Card className="p-6">
            <div className="flex flex-col items-center text-center">
              <Avatar first={e.firstName} last={e.lastName} color={e.avatarColor} size="xl" />
              <p className="mt-3 text-lg font-bold text-slate-900">
                {e.firstName} {e.lastName}
              </p>
              <p className="text-[13px] text-slate-500">{[e.jobTitle, e.departmentName].filter(Boolean).join(" · ") || "—"}</p>
              <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">{e.employeeNo}</span>
                <StatusPill status={e.effectiveStatus} />
              </div>
            </div>
            <dl className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-[13px]">
              <Row label="Hire date" value={fmtDate(e.hireDate)} />
              <Row label="Service" value={e.hireDate ? `${service.toFixed(1)} years` : "—"} />
              <Row label="Department" value={<DeptPill name={e.departmentName} color={e.departmentColor} />} />
              <Row label="Manager" value={e.managerName ?? "—"} />
              <Row label="HRIS access" value={<RolePill role={e.crmRole === "admin" ? "it_head" : e.hrRole} />} />
            </dl>
          </Card>

          <Card className="p-5">
            <CardTitle>Personal Info</CardTitle>
            <div className="space-y-3">
              <Info icon="cake" label="Date of birth" value={fmtDate(e.dateOfBirth)} />
              <Info icon="mail" label="Email" value={e.email ?? "—"} />
              <Info icon="phone" label="Phone" value={e.phone ?? "—"} />
              <Info icon="fingerprint" label="Attendance machine ID" value={e.deviceUserId ?? "—"} />
            </div>
          </Card>

          {e.reports.length ? (
            <Card className="p-5">
              <CardTitle icon="users">Direct reports ({e.reports.length})</CardTitle>
              <div className="space-y-1">
                {e.reports.map((r) => (
                  <Link key={r.id} href={`/employees/${r.id}`} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-slate-50">
                    <Avatar first={r.firstName} last={r.lastName} color={r.avatarColor} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-slate-800">
                        {r.firstName} {r.lastName}
                      </span>
                      <span className="block truncate text-[11px] text-slate-400">{r.jobTitle ?? ""}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </Card>
          ) : null}
        </div>

        <div className="grid content-start gap-4 xl:grid-cols-2">
          {gross !== null ? (
            <Card className="p-5">
              <CardTitle icon="wallet">Compensation</CardTitle>
              <dl className="space-y-2.5 text-[13px]">
                <Row label="Basic salary" value={aed(e.baseSalary)} />
                <Row label="Housing allowance" value={aed(e.housingAllowance)} />
                <Row label="Other allowance" value={aed(e.otherAllowance)} />
                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
                  <dt className="font-semibold text-slate-700">Gross salary / month</dt>
                  <dd className="text-base font-bold text-slate-900">{aed(gross)}</dd>
                </div>
                <Row label="Payroll" value={e.inPayroll ? "Included" : "Not included"} />
              </dl>
            </Card>
          ) : null}

          <Card className="p-5">
            <CardTitle icon="link">Sign-in</CardTitle>
            {e.userId ? (
              <dl className="space-y-2.5 text-[13px]">
                <Row label="Account" value={e.accountEmail ?? "—"} />
                <Row label="Uses" value={e.crmRole === "staff" ? "HRIS only" : "CRM and HRIS"} />
                <Row label="Status" value={e.accountActive ? "Active" : "Turned off"} />
              </dl>
            ) : (
              <p className="text-[13px] text-slate-500">
                No sign-in yet.{" "}
                {hrCan(viewer, "manageAccounts") ? (
                  <Link href="/settings" className="font-medium text-blue-700 underline">
                    Give access in Settings
                  </Link>
                ) : (
                  "An administrator can give access in Settings."
                )}
              </p>
            )}
          </Card>

          <Card className="p-5 xl:col-span-2">
            <CardTitle icon="calendar">Leave, attendance and documents</CardTitle>
            <p className="text-[13px] text-slate-500">Leave balances, the attendance calendar, deductions, assets and documents will show here as those parts move over from the old HRIS.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-slate-400">{label}</dt>
      <dd className="truncate text-right font-medium text-slate-700">{value}</dd>
    </div>
  );
}

function Info({ icon, label, value }: { icon: HrIconName; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-50 text-slate-400">
        <HrIcon name={icon} className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] text-slate-400">{label}</span>
        <span className="block truncate text-[13px] font-medium text-slate-800">{value}</span>
      </span>
    </div>
  );
}
