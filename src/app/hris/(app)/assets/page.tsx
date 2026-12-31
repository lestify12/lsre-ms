import Link from "next/link";
import { createAssetAction } from "@/actions/hris-assets";
import { ActionForm } from "@/components/form";
import { requireHrViewer } from "@/lib/hris/access";
import { ASSET_STATUSES, ASSET_STATUS_LABEL } from "@/lib/hris/assets";
import { hrCan } from "@/lib/hris/rules";
import { assetStats, listAssets } from "@/lib/services/hris-assets";
import { AssetFields, AssetStatusPill, LetterPill } from "../../asset-ui";
import { HrDrawer } from "../../hr-drawer";
import { HrIcon } from "../../icons";
import { PersonCell } from "../../leave-ui";
import { Card, CardTitle, Empty, NoAccess, StatCard, aed, cx, fmtDate } from "../../ui";

export const metadata = { title: "Assets" };

export default async function AssetsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "manageAssets")) return <NoAccess />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const status = typeof sp.status === "string" ? sp.status : "";
  const [stats, rows] = await Promise.all([assetStats(viewer), listAssets(viewer, { q, status })]);
  const chip = (on: boolean) => cx("rounded-full px-3 py-1 text-[12px] font-medium", on ? "bg-[#0b1522] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200");
  const href = (s: string) => `/assets?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(q ? { q } : {}) })}`;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Assets" value={stats.total} icon="monitor" tone="blue" />
        <StatCard label="Assigned" value={stats.assigned} icon="userCheck" tone="green" href="/assets?status=assigned" />
        <StatCard label="Available" value={stats.available} icon="check" tone="slate" href="/assets?status=available" />
        <StatCard label="Total Value" value={aed(stats.value)} icon="wallet" tone="amber" />
      </div>
      <Card className="p-5">
        <CardTitle
          icon="monitor"
          aside={
            <HrDrawer label="Add asset" look="primary" icon={<HrIcon name="plus" className="size-4" />} size="lg">
              <ActionForm action={createAssetAction} submitLabel="Add asset">
                <AssetFields />
              </ActionForm>
            </HrDrawer>
          }
        >
          Company assets
        </CardTitle>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <Link href={href("")} className={chip(!status)}>
              All
            </Link>
            {ASSET_STATUSES.map((s) => (
              <Link key={s} href={href(s)} className={chip(status === s)}>
                {ASSET_STATUS_LABEL[s]}
              </Link>
            ))}
          </div>
          <form action="/assets" className="flex items-center gap-2">
            {status ? <input type="hidden" name="status" value={status} /> : null}
            <label className="relative">
              <span className="sr-only">Search</span>
              <HrIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input name="q" defaultValue={q} placeholder="Name, serial, tag or person" className="w-64 rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-[13px] focus:border-blue-600 focus:outline-none" />
            </label>
          </form>
        </div>
        {rows.length === 0 ? (
          <Empty>{q || status ? "No assets match." : "No assets yet. Add the company's laptops, phones, SIM cards and so on."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  <th className="py-2 font-semibold">Asset</th>
                  <th className="py-2 font-semibold">Status</th>
                  <th className="py-2 font-semibold">With</th>
                  <th className="py-2 font-semibold">Handover letter</th>
                  <th className="py-2 text-right font-semibold">Cost</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5">
                      <Link href={`/assets/${a.id}`} className="font-semibold text-slate-800 hover:text-blue-700">
                        {a.name}
                      </Link>
                      <span className="block text-[11px] text-slate-400">{[a.tag, a.category, a.serial].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="py-2.5">
                      <AssetStatusPill status={a.status} />
                    </td>
                    <td className="py-2.5">
                      {a.assignedTo && a.firstName ? (
                        <PersonCell
                          first={a.firstName}
                          last={a.lastName}
                          color={a.avatarColor}
                          sub={a.holderStatus === "terminated" ? "Left the company — take it back" : a.assignedDate ? `Since ${fmtDate(a.assignedDate)}` : null}
                          href={`/employees/${a.assignedTo}`}
                        />
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="py-2.5">{a.assignedTo ? <LetterPill letter={a.letter} /> : <span className="text-slate-300">—</span>}</td>
                    <td className="py-2.5 text-right tabular-nums">{a.cost ? aed(a.cost) : "—"}</td>
                    <td className="py-2.5 text-right">
                      <Link href={`/assets/${a.id}`} className="rounded-lg px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-50">
                        Open
                      </Link>
                    </td>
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
