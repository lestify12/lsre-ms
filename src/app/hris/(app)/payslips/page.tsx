import { notFound } from "next/navigation";
import { requireHrViewer } from "@/lib/hris/access";
import { PAYROLL_ON } from "@/lib/hris/rules";
import { myPayslips } from "@/lib/services/hris-payroll";
import { money, monthLabel } from "../../payroll-ui";
import { Card, CardTitle, Empty } from "../../ui";

export const metadata = { title: "Payslips" };

export default async function PayslipsPage() {
  if (!PAYROLL_ON) notFound();
  const viewer = await requireHrViewer();
  const slips = await myPayslips(viewer);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Card className="p-5">
        <CardTitle icon="receipt">My Payslips</CardTitle>
        {!viewer.employeeId ? (
          <Empty>Your account isn&apos;t linked to a staff record yet. Ask HR.</Empty>
        ) : slips.length === 0 ? (
          <Empty>No payslips yet. They appear here once HR closes the month&apos;s payroll.</Empty>
        ) : (
          <div className="divide-y divide-slate-100">
            {slips.map((s) => {
              const ym = s.month.slice(0, 7);
              return (
                <a key={ym} href={`/payslip/${ym}/${viewer.employeeId}`} target="_blank" className="flex items-center justify-between gap-3 rounded-xl px-2 py-3 hover:bg-slate-50">
                  <span>
                    <span className="block text-[14px] font-semibold text-slate-800">{monthLabel(ym)}</span>
                    <span className="block text-[12px] text-slate-400">
                      Gross {money(s.gross)} · Deductions {money(s.totalDeductions)}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[11px] tracking-wide text-slate-400 uppercase">Net pay</span>
                    <span className="block text-[15px] font-bold text-slate-900 tabular-nums">AED {money(s.net)}</span>
                  </span>
                </a>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
