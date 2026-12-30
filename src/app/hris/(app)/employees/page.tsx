import Link from "next/link";
import { requireHrViewer } from "@/lib/hris/access";
import { EMPLOYEE_STATUSES, HR_ROLES, HR_ROLE_LABEL, STATUS_LABEL, hrCan } from "@/lib/hris/rules";
import { listDepartments, listEmployees } from "@/lib/services/hris";
import { HrIcon } from "../../icons";
import { Avatar, Card, DeptPill, NoAccess, RolePill, StatusPill, cx, fmtDate, primaryButton, secondaryButton } from "../../ui";

export const metadata = { title: "Employees" };

const PER_PAGE = 9;

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seeEmployees")) return <NoAccess />;
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const filter = { q: one("q"), dept: one("dept"), role: one("role"), status: one("status") };
  const [all, departments] = await Promise.all([listEmployees(viewer, filter), listDepartments()]);
  const page = Math.max(1, Number(one("page")) || 1);
  const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
  const shown = all.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const active = all.filter((e) => e.effectiveStatus === "active").length;
  const probation = all.filter((e) => e.effectiveStatus === "probation").length;
  const onLeave = all.filter((e) => e.effectiveStatus === "on_leave").length;
  const query = (p: number) => {
    const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]);
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return s ? `/employees?${s}` : "/employees";
  };
  const select = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700 focus:border-blue-600 focus:outline-none";

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-4 p-5">
        <span className="grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-600">
          <HrIcon name="users" className="size-6" />
        </span>
        <div className="mr-auto">
          <p className="text-xl font-bold text-slate-900">
            {all.length} Employee{all.length === 1 ? "" : "s"}
          </p>
          <p className="flex flex-wrap gap-3 text-xs text-slate-500">
            <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-emerald-500" />{active} Active</span>
            <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-amber-500" />{probation} Probation</span>
            <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-sky-500" />{onLeave} On leave</span>
          </p>
        </div>
        {hrCan(viewer, "manageEmployees") ? (
          <Link href="/employees/new" className={primaryButton}>
            <HrIcon name="userPlus" className="size-4" />
            Add employee
          </Link>
        ) : null}
      </Card>

      <form className="flex flex-wrap items-center gap-2" role="search">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Search</span>
          <HrIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input name="q" defaultValue={filter.q} placeholder="Search name, email, ID, title…" className={cx(select, "w-full pl-9")} />
        </label>
        <select name="role" defaultValue={filter.role} className={select} aria-label="Role">
          <option value="">All roles</option>
          {HR_ROLES.map((r) => (
            <option key={r} value={r}>
              {HR_ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <select name="dept" defaultValue={filter.dept} className={select} aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.code} value={d.code}>
              {d.name}
            </option>
          ))}
          <option value="none">Unassigned</option>
        </select>
        <select name="status" defaultValue={filter.status} className={select} aria-label="Status">
          <option value="">All status</option>
          {EMPLOYEE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <button type="submit" className={secondaryButton}>
          Filter
        </button>
        {Object.values(filter).some(Boolean) ? (
          <Link href="/employees" className="px-2 text-[13px] text-slate-500 underline hover:text-slate-800">
            Clear
          </Link>
        ) : null}
      </form>

      {shown.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="font-semibold text-slate-800">No employees found</p>
          <p className="mt-1 text-sm text-slate-500">
            {all.length === 0 && !Object.values(filter).some(Boolean) ? "Add your staff, or bring everyone in from the CRM in Settings." : "Try another search or filter."}
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((e) => (
            <Link key={e.id} href={`/employees/${e.id}`} className="hr-card block p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
              <div className="flex flex-col items-center text-center">
                <Avatar first={e.firstName} last={e.lastName} color={e.avatarColor} size="lg" />
                <p className="mt-3 font-semibold text-slate-900">
                  {e.firstName} {e.lastName}
                </p>
                <p className="text-xs text-slate-400">{e.email ?? "No email"}</p>
              </div>
              <dl className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-[13px]">
                <Item label="Employee ID" value={<span className="font-medium text-slate-800"># {e.employeeNo}</span>} />
                <Item label="Role" value={<span className="font-medium text-slate-800">{e.jobTitle ?? "—"}</span>} />
                <Item label="Department" value={<DeptPill name={e.departmentName} color={e.departmentColor} />} />
                <Item label="Status" value={<StatusPill status={e.effectiveStatus} />} />
                <Item label="Joining Date" value={<span className="text-slate-700">{fmtDate(e.hireDate)}</span>} />
                {e.hrRole !== "employee" ? <Item label="HRIS access" value={<RolePill role={e.hrRole} />} /> : null}
              </dl>
            </Link>
          ))}
        </div>
      )}

      {pages > 1 ? (
        <nav className="flex items-center justify-end gap-2 text-[13px] text-slate-500" aria-label="Pages">
          <span>
            {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, all.length)} of {all.length}
          </span>
          <Link href={query(Math.max(1, page - 1))} className={cx(secondaryButton, "px-2 py-1", page === 1 && "pointer-events-none opacity-40")} aria-label="Previous page">
            <HrIcon name="chevronLeft" className="size-4" />
          </Link>
          <span>
            Page {page} / {pages}
          </span>
          <Link href={query(Math.min(pages, page + 1))} className={cx(secondaryButton, "px-2 py-1", page === pages && "pointer-events-none opacity-40")} aria-label="Next page">
            <HrIcon name="chevronRight" className="size-4" />
          </Link>
        </nav>
      ) : null}
    </div>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-slate-400">{label}</dt>
      <dd className="truncate">{value}</dd>
    </div>
  );
}
