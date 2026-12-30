import { notFound } from "next/navigation";
import Link from "next/link";
import { closeMonthAction, reopenMonthAction } from "@/actions/hris-payroll";
import { ActionForm } from "@/components/form";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan, PAYROLL_ON } from "@/lib/hris/rules";
import { payrollMonth } from "@/lib/services/hris-payroll";
import { monthParam } from "../../calendar";
import { HrIcon } from "../../icons";
import { PersonCell } from "../../leave-ui";
import { money, monthLabel } from "../../payroll-ui";
import { MonthNav } from "../../timesheet";
import { Card, CardTitle, Empty, NoAccess, Pill, StatCard } from "../../ui";

export const metadata = { title: "Payroll" };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!PAYROLL_ON) notFound();
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seePayroll")) return <NoAccess />;
  const sp = await searchParams;
  const { year, month } = monthParam(sp.m);
  const q = typeof sp.q === "string" ? sp.q : "";
  const m = `${year}-${String(month).padStart(2, "0")}`;
  const { run, rows, totals, started } = await payrollMonth(viewer, year, month, q);

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Employees" value={totals.employees} icon="users" tone="blue" />
        <StatCard label="Total Gross" value={`AED ${money(totals.gross)}`} icon="wallet" tone="slate" />
        <StatCard label="Total Deductions" value={`AED ${money(totals.deductions)}`} icon="x" tone="rose" />
        <StatCard label="Total Net Pay" value={`AED ${money(totals.net)}`} icon="check" tone="green" />
      </div>

      <Card className="p-5">
        <CardTitle icon="wallet" aside={<MonthNav year={year} month={month} href={(x) => `/payroll?m=${x}`} />}>
          Payroll Register — {monthLabel(m)}
        </CardTitle>
        <div className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-[13px] ${run ? "bg-emerald-50 text-emerald-900" : "bg-slate-50 text-slate-600"}`}>
          {run ? (
            <>
              <span className="flex items-center gap-2">
                <Pill tone="green" dot>
                  Closed
                </Pill>
                Closed {run.closedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" })}
                {run.closedByName ? ` by ${run.closedByName}` : ""}. These payslips are saved and staff can see theirs.
              </span>
              <ActionForm
                action={reopenMonthAction}
                submitLabel="Reopen month"
                submitVariant="ghost"
                confirm="Reopen this month? The saved payslips are removed, staff stop seeing them, and the figures are worked out again from today's data."
              >
                <input type="hidden" name="month" value={m} />
              </ActionForm>
            </>
          ) : (
            <>
              <span className="flex items-center gap-2">
                <Pill tone="amber" dot>
                  Draft
                </Pill>
                Worked out live from salaries, attendance and leave. Check it, then close the month to save the payslips.
              </span>
              {started ? (
                <ActionForm
                  action={closeMonthAction}
                  submitLabel="Close month"
                  confirm={`Close ${monthLabel(m)}? Each payslip is saved as it is now and staff can see theirs. Later changes to attendance or salaries won't change it unless you reopen the month.`}
                >
                  <input type="hidden" name="month" value={m} />
                </ActionForm>
              ) : null}
            </>
          )}
        </div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <form action="/payroll" className="flex items-center gap-2">
            <input type="hidden" name="m" value={m} />
            <label className="relative">
              <span className="sr-only">Search by name</span>
              <HrIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input name="q" defaultValue={q} placeholder="Search by name" className="w-56 rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-[13px] focus:border-blue-600 focus:outline-none" />
            </label>
          </form>
          <a href={`/payroll-export?m=${m}`} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
            Export CSV
          </a>
        </div>
        {rows.length === 0 ? (
          <Empty>No one in payroll for this month.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  <th className="py-2 font-semibold">Employee</th>
                  <th className="py-2 text-right font-semibold">Basic</th>
                  <th className="py-2 text-right font-semibold">Allowances</th>
                  <th className="py-2 text-right font-semibold">Extra</th>
                  <th className="py-2 text-right font-semibold">Gross</th>
                  <th className="py-2 text-right font-semibold">Deductions</th>
                  <th className="py-2 text-right font-semibold">Net Pay</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {rows.map((r) => (
                  <tr key={r.employeeId}>
                    <td className="py-2.5">
                      <PersonCell first={r.firstName} last={r.lastName} color={r.avatarColor} sub={`${r.employeeNo}${r.department ? ` · ${r.department}` : ""}`} />
                    </td>
                    <td className="py-2.5 text-right">{money(r.basic)}</td>
                    <td className="py-2.5 text-right">{money(r.allowances)}</td>
                    <td className="py-2.5 text-right">{r.extra ? money(r.extra) : "—"}</td>
                    <td className="py-2.5 text-right font-medium text-slate-800">{money(r.gross)}</td>
                    <td className="py-2.5 text-right text-rose-700">{r.totalDeductions ? `−${money(r.totalDeductions)}` : "—"}</td>
                    <td className="py-2.5 text-right font-semibold text-slate-900">{money(r.net)}</td>
                    <td className="py-2.5 text-right">
                      <Link href={`/payroll/${r.employeeId}?m=${m}`} className="rounded-lg px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-50">
                        Payslip
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-semibold text-slate-900 tabular-nums">
                  <td className="py-3">Total ({totals.employees})</td>
                  <td className="py-3 text-right">{money(rows.reduce((s, r) => s + r.basic, 0))}</td>
                  <td className="py-3 text-right">{money(rows.reduce((s, r) => s + r.allowances, 0))}</td>
                  <td className="py-3 text-right">{money(rows.reduce((s, r) => s + r.extra, 0))}</td>
                  <td className="py-3 text-right">{money(totals.gross)}</td>
                  <td className="py-3 text-right text-rose-700">−{money(totals.deductions)}</td>
                  <td className="py-3 text-right">{money(totals.net)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="mt-4 text-[12px] text-slate-400">
          UAE has no personal income tax. Deductions: late and early-leaving fines, absence without leave and unpaid leave (basic ÷ 26 a day), and lines HR adds. No
          payments are made from here. Directors and people marked &quot;not in payroll&quot; aren&apos;t listed.
        </p>
      </Card>
    </div>
  );
}
