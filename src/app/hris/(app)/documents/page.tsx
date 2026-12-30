import Link from "next/link";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { allDocuments } from "@/lib/services/hris-documents";
import { dubaiToday } from "../../calendar";
import { ExpiryPill } from "../../documents-ui";
import { HrIcon } from "../../icons";
import { PersonCell } from "../../leave-ui";
import { Card, CardTitle, Empty, NoAccess, cx, fmtDate } from "../../ui";

export const metadata = { title: "Documents" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "manageEmployees")) return <NoAccess />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const expiring = sp.show !== "all";
  const today = dubaiToday();
  const docs = await allDocuments(viewer, { q, expiring, today });
  const tab = (on: boolean) => cx("rounded-lg px-3 py-1.5 text-[13px] font-medium", on ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800");
  const qs = q ? `&q=${encodeURIComponent(q)}` : "";

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Card className="p-5">
        <CardTitle icon="id">Staff documents</CardTitle>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-xl bg-slate-100 p-1">
            <Link href={`/documents?show=expiring${qs}`} className={tab(expiring)}>
              Expired or expiring in 60 days
            </Link>
            <Link href={`/documents?show=all${qs}`} className={tab(!expiring)}>
              All
            </Link>
          </div>
          <form action="/documents" className="flex items-center gap-2">
            <input type="hidden" name="show" value={expiring ? "expiring" : "all"} />
            <label className="relative">
              <span className="sr-only">Search</span>
              <HrIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input name="q" defaultValue={q} placeholder="Name, person or category" className="w-64 rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-[13px] focus:border-blue-600 focus:outline-none" />
            </label>
          </form>
        </div>
        {docs.length === 0 ? (
          <Empty>{expiring ? "Nothing expired or expiring in the next 60 days." : "No documents yet. Add them on each person's profile."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  <th className="py-2 font-semibold">Employee</th>
                  <th className="py-2 font-semibold">Document</th>
                  <th className="py-2 font-semibold">Added</th>
                  <th className="py-2 font-semibold">Expiry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5">
                      <PersonCell first={d.firstName} last={d.lastName} color={d.avatarColor} sub={d.employeeNo} href={`/employees/${d.employeeId}`} />
                    </td>
                    <td className="py-2.5">
                      <a href={`/document/${d.id}`} target="_blank" className="font-semibold text-slate-800 hover:text-blue-700">
                        {d.name}
                      </a>
                      <span className="block text-[11px] text-slate-400">{d.category}</span>
                    </td>
                    <td className="py-2.5 text-slate-500">{fmtDate(d.createdAt.toISOString().slice(0, 10))}</td>
                    <td className="py-2.5">{d.expiryDate ? <ExpiryPill date={d.expiryDate} today={today} /> : <span className="text-slate-300">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
