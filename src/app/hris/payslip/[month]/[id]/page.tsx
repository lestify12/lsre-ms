import { Suspense } from "react";
import { notFound } from "next/navigation";
import { OFFICE } from "@/app/site/contact-info";
import { requireHrViewer } from "@/lib/hris/access";
import { PAYROLL_ON } from "@/lib/hris/rules";
import { getPayslip } from "@/lib/services/hris-payroll";
import type { PayLine } from "@/lib/hris/payroll";
import { money, monthLabel } from "../../../payroll-ui";
import { PrintButton } from "../../../print-button";

export const metadata = { title: "Payslip" };

type Params = Promise<{ month: string; id: string }>;

export default function PayslipDocPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <Payslip params={params} />
    </Suspense>
  );
}

function Rows({ lines }: { lines: PayLine[] }) {
  return lines.map((l, i) => (
    <tr key={i}>
      <td className="py-1.5 pr-3">
        {l.label}
        {l.detail ? <span className="text-[10px] text-slate-500"> · {l.detail}</span> : null}
      </td>
      <td className="py-1.5 text-right tabular-nums">{money(l.amount)}</td>
    </tr>
  ));
}

async function Payslip({ params }: { params: Params }) {
  if (!PAYROLL_ON) notFound();
  const { month, id } = await params;
  const match = month.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await requireHrViewer();
  const slip = await getPayslip(viewer, Number(match[1]), Number(match[2]), id);
  if (!slip) notFound();
  const r = slip.row;
  const ref = `PS-${r.employeeNo.replace(/^EMP-/, "")}-${month.replace("-", "")}`;
  const issued = (slip.run?.closedAt ?? new Date()).toLocaleDateString("en-GB", { timeZone: "Asia/Dubai" }).replace(/\//g, "-");

  return (
    <div className="min-h-full bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 14mm } @media print { .no-print { display: none !important } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-2">
        <span className="text-[13px] text-slate-500">{slip.run ? "Payslip" : "Draft — this month isn't closed yet"}</span>
        <PrintButton />
      </div>
      <div className="mx-auto max-w-[210mm] bg-white p-[14mm] text-[12px] text-slate-800 shadow-sm print:max-w-none print:p-0 print:shadow-none">
        <div className="flex items-start justify-between border-b-2 border-[#0b1522] pb-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-wide-navy.png" alt="Luxe Signature Real Estate" className="h-10 w-auto" />
          <div className="text-right text-[10px] leading-relaxed text-slate-500">
            <p className="font-semibold text-slate-700">Luxe Signature Real Estate L.L.C</p>
            {OFFICE.address.map((a) => (
              <p key={a}>{a}</p>
            ))}
            <p>
              {OFFICE.phone} · {OFFICE.email}
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-end justify-between">
          <div>
            <p className="text-[18px] font-bold tracking-wide text-[#0b1522]">PAYSLIP</p>
            <p className="text-slate-500">{monthLabel(month)}</p>
          </div>
          <div className="text-right text-[11px] text-slate-500">
            <p>Ref {ref}</p>
            <p>Issued {issued}</p>
            {slip.run ? null : <p className="font-semibold text-amber-700">DRAFT</p>}
          </div>
        </div>

        <table className="mt-4 w-full border border-slate-200 text-[11px]">
          <tbody>
            <tr className="border-b border-slate-200">
              <td className="w-1/4 bg-slate-50 px-3 py-1.5 text-slate-500">Employee</td>
              <td className="px-3 py-1.5 font-semibold">{r.name}</td>
              <td className="w-1/4 bg-slate-50 px-3 py-1.5 text-slate-500">Employee No</td>
              <td className="px-3 py-1.5">{r.employeeNo}</td>
            </tr>
            <tr>
              <td className="bg-slate-50 px-3 py-1.5 text-slate-500">Position</td>
              <td className="px-3 py-1.5">{r.jobTitle ?? "—"}</td>
              <td className="bg-slate-50 px-3 py-1.5 text-slate-500">Department</td>
              <td className="px-3 py-1.5">{r.department ?? "—"}</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-5 grid grid-cols-2 gap-6">
          <div>
            <p className="mb-1 border-b border-slate-300 pb-1 text-[11px] font-bold tracking-wide text-[#0b1522] uppercase">Earnings (AED)</p>
            <table className="w-full">
              <tbody>
                <Rows lines={r.earnings} />
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 font-semibold">
                  <td className="py-1.5">Gross pay</td>
                  <td className="py-1.5 text-right tabular-nums">{money(r.gross)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div>
            <p className="mb-1 border-b border-slate-300 pb-1 text-[11px] font-bold tracking-wide text-[#0b1522] uppercase">Deductions (AED)</p>
            <table className="w-full">
              <tbody>
                {r.deductions.length ? (
                  <Rows lines={r.deductions} />
                ) : (
                  <tr>
                    <td className="py-1.5 text-slate-400">None</td>
                    <td />
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 font-semibold">
                  <td className="py-1.5">Total deductions</td>
                  <td className="py-1.5 text-right tabular-nums">{money(r.totalDeductions)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between rounded-md bg-[#0b1522] px-5 py-3 text-white">
          <span className="text-[12px] font-semibold tracking-wide uppercase">Net pay</span>
          <span className="text-[18px] font-bold tabular-nums">AED {money(r.net)}</span>
        </div>

        <p className="mt-8 border-t border-slate-200 pt-3 text-center text-[9.5px] text-slate-400">
          System-generated by the LSRE HRIS on {issued} · No signature required · UAE has no personal income tax.
        </p>
      </div>
    </div>
  );
}
