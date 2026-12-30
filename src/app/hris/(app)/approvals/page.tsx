import Link from "next/link";
import { recordLeaveAction } from "@/actions/hris-leave";
import { ActionForm } from "@/components/form";
import { requireHrViewer } from "@/lib/hris/access";
import { LEAVE_STATUSES, LEAVE_STATUS_LABEL } from "@/lib/hris/leave";
import { hrCan } from "@/lib/hris/rules";
import { listEmployees } from "@/lib/services/hris";
import { holidaysAround, listLeaveRequests, listLeaveTypes } from "@/lib/services/hris-leave";
import { dubaiToday } from "../../calendar";
import { HrIcon } from "../../icons";
import { LeaveFields } from "../../leave-fields";
import { LeaveStatusPill, LeaveTypeTag, PersonCell, dateRange } from "../../leave-ui";
import { Card, CardTitle, Empty, NoAccess, cx, fmtDate } from "../../ui";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seeEmployees")) return <NoAccess />;
  const sp = await searchParams;
  const status = typeof sp.status === "string" && (sp.status === "all" || (LEAVE_STATUSES as readonly string[]).includes(sp.status)) ? sp.status : "pending";
  const q = typeof sp.q === "string" ? sp.q : "";
  const canRecord = hrCan(viewer, "editAttendance");
  const today = dubaiToday();
  const [rows, pendingRows, types, holidays, people] = await Promise.all([
    listLeaveRequests(viewer, { status, q }),
    status === "pending" ? Promise.resolve(null) : listLeaveRequests(viewer, { status: "pending" }),
    listLeaveTypes(),
    canRecord ? holidaysAround(today) : Promise.resolve([]),
    canRecord ? listEmployees(viewer) : Promise.resolve([]),
  ]);
  const pending = status === "pending" ? rows.length : pendingRows!.length;
  const tabs = [{ key: "pending", label: `Pending${pending ? ` (${pending})` : ""}` }, { key: "approved", label: "Approved" }, { key: "all", label: "All" }];

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-2xl bg-white p-1 shadow-sm ring-1 ring-slate-100">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={t.key === "pending" ? "/approvals" : `/approvals?status=${t.key}`}
              className={cx("rounded-xl px-4 py-2 text-[13px] font-semibold", status === t.key ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:text-slate-800")}
            >
              {t.label}
            </Link>
          ))}
        </div>
        <form className="flex items-center gap-2" action="/approvals">
          {status !== "pending" ? <input type="hidden" name="status" value={status} /> : null}
          <label className="relative">
            <span className="sr-only">Search by name</span>
            <HrIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <input name="q" defaultValue={q} placeholder="Search by name" className="w-56 rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-[13px] focus:border-blue-600 focus:outline-none" />
          </label>
          {status === "all" ? (
            <select name="status" defaultValue="all" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700">
              <option value="all">Any status</option>
              {LEAVE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {LEAVE_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          ) : null}
        </form>
      </div>

      <div className={cx("grid gap-4", canRecord && "lg:grid-cols-[1fr_22rem]")}>
        <Card className="p-5">
          <CardTitle icon="approvals">{status === "pending" ? "Waiting for a decision" : "Leave"}</CardTitle>
          {rows.length === 0 ? (
            <Empty>{status === "pending" ? "Nothing waiting. New requests show here." : "No leave found."}</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                    <th className="py-2 font-semibold">Employee</th>
                    <th className="py-2 font-semibold">Type</th>
                    <th className="py-2 font-semibold">Dates</th>
                    <th className="py-2 font-semibold">Days</th>
                    <th className="py-2 font-semibold">Status</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3">
                        <PersonCell first={r.firstName} last={r.lastName} color={r.avatarColor} sub={r.departmentName ?? r.employeeNo} />
                      </td>
                      <td className="py-3">
                        <LeaveTypeTag name={r.typeName} color={r.typeColor} />
                      </td>
                      <td className="py-3 text-slate-700">{dateRange(r.startDate, r.endDate)}</td>
                      <td className="py-3 font-semibold text-slate-800">{Number(r.days)}</td>
                      <td className="py-3">
                        <LeaveStatusPill status={r.status} />
                        {r.recordedByHr ? <p className="mt-1 text-[11px] text-slate-400">Recorded by HR</p> : r.status === "pending" ? <p className="mt-1 text-[11px] text-slate-400">Asked {fmtDate(r.createdAt.toISOString())}</p> : null}
                      </td>
                      <td className="py-3 text-right">
                        <Link href={`/approvals/${r.id}`} className="rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-blue-700 hover:bg-blue-50">
                          {r.status === "pending" ? "Review" : "Open"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {canRecord ? (
          <Card className="h-fit p-5">
            <CardTitle icon="plus">Record leave</CardTitle>
            <p className="-mt-3 mb-4 text-xs text-slate-400">For leave already agreed (or taken before the HRIS). Saved as approved.</p>
            <ActionForm action={recordLeaveAction} submitLabel="Record leave" resetOnSuccess>
              <LeaveFields
                types={types.map((t) => ({ code: t.code, name: t.name, color: t.color, paid: t.paid, available: null, entitlement: Number(t.days) }))}
                holidays={holidays}
                employees={people.filter((p) => p.effectiveStatus !== "terminated").map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`.trim() }))}
              />
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
