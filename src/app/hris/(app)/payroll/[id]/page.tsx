import Link from "next/link";
import { notFound } from "next/navigation";
import { addAdjustmentAction, deleteAdjustmentAction } from "@/actions/hris-payroll";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan, PAYROLL_ON } from "@/lib/hris/rules";
import { getPayslip } from "@/lib/services/hris-payroll";
import { monthParam } from "../../../calendar";
import { HrDrawer } from "../../../hr-drawer";
import { HrIcon } from "../../../icons";
import { LineList, money, monthLabel } from "../../../payroll-ui";
import { MonthNav } from "../../../timesheet";
import { Avatar, Card, CardTitle, NoAccess, Pill } from "../../../ui";

export const metadata = { title: "Payslip" };

const FINE_LABEL = { late: "Late", early: "Left early", absent: "Absent", unpaid: "Unpaid leave" } as const;

export default async function PayrollPersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!PAYROLL_ON) notFound();
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "seePayroll")) return <NoAccess />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { year, month } = monthParam(sp.m);
  const m = `${year}-${String(month).padStart(2, "0")}`;
  const slip = await getPayslip(viewer, year, month, id);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/payroll?m=${m}`} className="flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
          <HrIcon name="arrowLeft" className="size-4" /> Back to payroll
        </Link>
        <MonthNav year={year} month={month} href={(x) => `/payroll/${id}?m=${x}`} />
      </div>
      {!slip ? (
        <Card className="p-8 text-center text-[13px] text-slate-500">Not in payroll for {monthLabel(m)}.</Card>
      ) : (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-center gap-3">
              <Avatar first={slip.row.firstName} last={slip.row.lastName} color={slip.row.avatarColor} size="lg" />
              <div>
                <p className="text-[15px] font-semibold text-slate-900">{slip.row.name}</p>
                <p className="text-[12px] text-slate-500">
                  {slip.row.employeeNo}
                  {slip.row.jobTitle ? ` · ${slip.row.jobTitle}` : ""}
                  {slip.row.department ? ` · ${slip.row.department}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              {slip.run ? (
                <Pill tone="green" dot>
                  Closed
                </Pill>
              ) : (
                <Pill tone="amber" dot>
                  Draft
                </Pill>
              )}
              <div className="text-right">
                <p className="text-[11px] tracking-wide text-slate-400 uppercase">Net pay · {monthLabel(m)}</p>
                <p className="text-xl font-bold text-slate-900 tabular-nums">AED {money(slip.row.net)}</p>
              </div>
              <a href={`/payslip/${m}/${id}`} target="_blank" className="rounded-xl bg-[#0b1522] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1f3a5f]">
                Payslip PDF
              </a>
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-5">
              <CardTitle icon="wallet">Earnings</CardTitle>
              <LineList lines={slip.row.earnings} total={slip.row.gross} tone="plus" empty="No earnings." />
            </Card>
            <Card className="p-5">
              <CardTitle icon="x">Deductions</CardTitle>
              <LineList lines={slip.row.deductions} total={slip.row.totalDeductions} tone="minus" empty="No deductions this month." />
            </Card>
          </div>

          {slip.run ? null : (
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="p-5">
                <CardTitle icon="clock">Fines and unpaid days</CardTitle>
                {slip.row.fines.length === 0 ? (
                  <p className="text-[13px] text-slate-400">None. Wrong day? Correct it in Team Attendance and it updates here.</p>
                ) : (
                  <>
                    <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-[13px]">
                      {slip.row.fines.map((f, i) => (
                        <div key={i} className="flex items-center justify-between gap-3 py-1.5">
                          <span>
                            <Link href={`/team-attendance/${id}?m=${m}&day=${f.day}`} className="font-medium text-slate-700 hover:text-blue-700">
                              {new Date(`${f.day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}
                            </Link>
                            <span className="text-slate-400"> · {FINE_LABEL[f.key]} · {f.detail}</span>
                          </span>
                          <span className="text-rose-700 tabular-nums">−{money(f.amount)}</span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] text-slate-400">Day rate AED {money(slip.row.dayRate)} (basic ÷ 26). Click a day to correct it in attendance.</p>
                  </>
                )}
              </Card>
              <Card className="p-5">
                <CardTitle icon="plus">Extra lines</CardTitle>
                <p className="mb-3 text-[12px] text-slate-500">A bonus or commission paid with this salary, or another deduction, for {monthLabel(m)} only.</p>
                {slip.adjustments.length ? (
                  <div className="mb-3 space-y-1.5">
                    {slip.adjustments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-[13px]">
                        <span>
                          {a.label} <span className="text-slate-400">· {a.kind === "earning" ? "earning" : "deduction"}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className={`tabular-nums ${a.kind === "earning" ? "text-emerald-700" : "text-rose-700"}`}>
                            {a.kind === "earning" ? "+" : "−"}
                            {money(a.amount)}
                          </span>
                          <ActionForm action={deleteAdjustmentAction} submitLabel="Remove" submitVariant="ghost" submitIcon={<HrIcon name="trash" className="size-4" />}>
                            <input type="hidden" name="id" value={a.id} />
                          </ActionForm>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
                <HrDrawer label="Add line" icon={<HrIcon name="plus" className="size-4" />} title="Add an extra line" description={`For ${monthLabel(m)} only.`} size="md">
                  <ActionForm action={addAdjustmentAction} submitLabel="Add line" successMessage="Line added">
                    <input type="hidden" name="employeeId" value={id} />
                    <input type="hidden" name="month" value={m} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <SelectField
                        name="kind"
                        label="Type"
                        options={[
                          { value: "earning", label: "Earning (adds)" },
                          { value: "deduction", label: "Deduction (takes off)" },
                        ]}
                      />
                      <TextField name="amount" label="Amount" prefix="AED" inputMode="decimal" required />
                    </div>
                    <TextField name="label" label="Description" placeholder="e.g. Commission — Palm Jumeirah sale" required />
                  </ActionForm>
                </HrDrawer>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
