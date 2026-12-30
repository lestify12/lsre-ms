import { CONDITION_LABEL, E_SIGN_CLAUSE, HANDOVER_ACK, RETURN_RELEASE, handoverTerms, type LetterData } from "@/lib/hris/assets";
import { OFFICE } from "@/app/site/contact-info";

const dt = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(/\//g, "-").replace(",", "");

function Field({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex gap-2">
      <span className="shrink-0 font-semibold">{label}:</span>
      <span className="min-w-40 flex-1 border-b border-dotted border-slate-400">{value}</span>
    </p>
  );
}

/** A company asset handover letter or return acknowledgment, as an A4 page. */
export function LetterDoc({
  kind,
  data,
  signatureUrl,
  signedName,
  signedAt,
}: {
  kind: string;
  data: LetterData;
  signatureUrl?: string | null;
  signedName?: string | null;
  signedAt?: Date | null;
}) {
  const t = kind === "handover" ? handoverTerms(data.terms ?? "general", data.company) : null;
  const stamp = signedAt ? `Electronically signed${signedName ? ` by ${signedName}` : ""} · ${dt(signedAt)} · verified by the LSRE HRIS` : null;
  return (
    <div className="mx-auto max-w-[210mm] bg-white p-[14mm] text-[11.5px] leading-relaxed text-slate-800 shadow-sm print:max-w-none print:p-0 print:shadow-none">
      <div className="flex items-start justify-between border-b-2 border-[#0b1522] pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo-wide-navy.png" alt="Luxe Signature Real Estate" className="h-10 w-auto" />
        <div className="text-right text-[10px] leading-relaxed text-slate-500">
          <p className="font-semibold text-slate-700">{data.company}</p>
          {OFFICE.address.map((a) => (
            <p key={a}>{a}</p>
          ))}
          <p>
            {OFFICE.phone} · {OFFICE.email}
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-8 gap-y-1.5">
        <Field label="License No." value={data.licence} />
        <Field label="Dated" value={data.date} />
        <Field label="Employee Name" value={data.name} />
        <Field label="Designation" value={data.designation} />
      </div>

      <h1 className="mt-6 text-center text-[15px] font-bold tracking-wide text-[#0b1522] underline">
        {kind === "handover" ? "COMPANY ASSET HANDOVER LETTER" : "COMPANY ASSET RETURN ACKNOWLEDGMENT"}
      </h1>

      <table className="mt-4 w-full border-collapse border border-slate-400 text-[11px]">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-400 px-2 py-1 text-left">SR</th>
            <th className="border border-slate-400 px-2 py-1 text-left">ITEM</th>
            <th className="border border-slate-400 px-2 py-1 text-left">DESCRIPTION</th>
            <th className="border border-slate-400 px-2 py-1 text-left">{kind === "handover" ? "RECEIVING" : "CONDITION ON RETURN"}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border border-slate-400 px-2 py-1.5">1</td>
            <td className="border border-slate-400 px-2 py-1.5">{data.item}</td>
            <td className="border border-slate-400 px-2 py-1.5">{data.description}</td>
            <td className="border border-slate-400 px-2 py-1.5">{kind === "return" && data.returnCondition ? CONDITION_LABEL[data.returnCondition] : signedAt ? "Received" : ""}</td>
          </tr>
        </tbody>
      </table>

      {t ? (
        <div className="mt-5 space-y-2">
          <p className="font-bold">{t.heading}</p>
          <p>{t.intro}</p>
          <p className="font-semibold">Usage Responsibilities:</p>
          {t.clauses.map(([title, body]) => (
            <p key={title}>
              <span className="font-semibold">{title}:</span> {body}
            </p>
          ))}
          <p className="font-semibold">Acknowledgment and Agreement:</p>
          <p>{HANDOVER_ACK}</p>
        </div>
      ) : (
        <div className="mt-5 space-y-2">
          <p className="font-bold">RETURN OF COMPANY PROPERTY</p>
          <p>
            This acknowledges that the employee named above has returned the company asset(s) listed in this document to {data.company}
            {data.date ? ` on ${data.date}` : ""}. The asset(s) were inspected and received in the condition recorded above.
          </p>
          {data.notes ? (
            <p>
              <span className="font-semibold">Condition / Remarks on return:</span> {data.notes}
            </p>
          ) : null}
          {data.deduction ? (
            <p>
              <span className="font-semibold">Recovery / Deduction:</span> A sum of AED {data.deduction.toLocaleString("en-US")} is to be recovered in respect of loss, shortage or
              damage noted above, in accordance with applicable UAE law and the employee&apos;s acknowledgment below.
            </p>
          ) : null}
          <p>
            <span className="font-semibold">Release:</span> {RETURN_RELEASE}
          </p>
        </div>
      )}

      <div className="mt-4 space-y-1">
        <p className="font-semibold">Electronic Signature &amp; Consent:</p>
        <p className="text-[10.5px] text-slate-600">{E_SIGN_CLAUSE}</p>
      </div>
      {t?.note ? <p className="mt-3 font-semibold text-rose-700">{t.note}</p> : null}

      <div className="mt-8 grid grid-cols-2 gap-10 break-inside-avoid">
        <div>
          <p className="font-semibold">{kind === "handover" ? "Employee Signature:" : "Returned by (Employee):"}</p>
          <div className="mt-1 flex h-20 items-end border-b border-slate-500">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {signatureUrl ? <img src={signatureUrl} alt="Signature" className="max-h-20 max-w-full object-contain" /> : null}
          </div>
          {stamp ? <p className="mt-1 text-[9.5px] text-emerald-700">{stamp}</p> : null}
          <p className="mt-1">Date: {data.date}</p>
        </div>
        <div>
          <p className="font-semibold">{kind === "handover" ? "Human Resource Department:" : "Received by (HR / IT Department):"}</p>
          <div className="mt-1 h-20 border-b border-slate-500" />
          <p className="mt-1">Date:</p>
        </div>
      </div>
    </div>
  );
}
