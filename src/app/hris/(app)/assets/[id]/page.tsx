import Link from "next/link";
import { notFound } from "next/navigation";
import { assetStatusAction, assignAssetAction, deleteAssetAction, reissueHandoverAction, returnAssetAction, updateAssetAction } from "@/actions/hris-assets";
import { ActionForm, DateField, SelectField, TextField } from "@/components/form";
import { getDb } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { requireHrViewer } from "@/lib/hris/access";
import { CONDITIONS, CONDITION_LABEL, EVENT_LABEL, defaultTerms } from "@/lib/hris/assets";
import { hrCan } from "@/lib/hris/rules";
import { getAsset } from "@/lib/services/hris-assets";
import { AssetFields, AssetStatusPill } from "../../../asset-ui";
import { dubaiToday } from "../../../calendar";
import { HrDrawer } from "../../../hr-drawer";
import { HrIcon } from "../../../icons";
import { Avatar, Card, CardTitle, NoAccess, Pill, aed, fmtDate } from "../../../ui";

export const metadata = { title: "Asset" };

const TERMS = [
  { value: "general", label: "General asset / equipment" },
  { value: "sim", label: "Phone & SIM card" },
];

export default async function AssetPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "manageAssets")) return <NoAccess />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let data: Awaited<ReturnType<typeof getAsset>>;
  try {
    data = await getAsset(viewer, id);
  } catch (e) {
    if (e instanceof DomainError && e.code === "not_found") notFound();
    throw e;
  }
  const { asset: a, events, letters } = data;
  const staff =
    a.status === "available"
      ? await getDb().selectFrom("hrEmployees").select(["id", "firstName", "lastName", "employeeNo"]).where("status", "!=", "terminated").orderBy("firstName").orderBy("lastName").execute()
      : [];
  const today = dubaiToday();
  const holderLetter = letters.find((l) => l.kind === "handover" && l.employeeId === a.assignedTo);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link href="/assets" className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
        <HrIcon name="arrowLeft" className="size-4" /> Back to assets
      </Link>

      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          {a.photoKey ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/asset-photo/${a.id}`} alt="" className="size-16 rounded-xl object-cover" />
          ) : (
            <span className="grid size-16 place-items-center rounded-xl bg-slate-50 text-slate-400">
              <HrIcon name="monitor" className="size-7" />
            </span>
          )}
          <div>
            <p className="text-lg font-bold text-slate-900">{a.name}</p>
            <p className="text-[12px] text-slate-500">{[a.tag, a.category, a.serial ? `S/N ${a.serial}` : null].filter(Boolean).join(" · ")}</p>
            <div className="mt-1.5 flex items-center gap-2">
              <AssetStatusPill status={a.status} />
              <Pill tone="slate">{CONDITION_LABEL[a.condition as keyof typeof CONDITION_LABEL] ?? a.condition}</Pill>
              {a.cost ? <span className="text-[12px] text-slate-500">{aed(a.cost)}</span> : null}
            </div>
          </div>
        </div>
        {a.assignedTo && a.firstName ? (
          <Link href={`/employees/${a.assignedTo}`} className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-2.5 hover:bg-slate-100">
            <Avatar first={a.firstName} last={a.lastName} color={a.avatarColor} />
            <span>
              <span className="block text-[11px] text-slate-400">With</span>
              <span className="block text-[14px] font-semibold text-slate-800">
                {a.firstName} {a.lastName}
              </span>
              <span className="block text-[11px] text-slate-400">since {fmtDate(a.assignedDate)}</span>
            </span>
          </Link>
        ) : null}
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        {a.status === "available" ? (
          <HrDrawer label="Give to someone" look="primary" icon={<HrIcon name="userPlus" className="size-4" />} description={`${a.name} · ${a.tag}`} size="md">
            <ActionForm action={assignAssetAction} submitLabel="Give and make handover letter" successMessage="Given. The handover letter is waiting for their signature.">
              <input type="hidden" name="assetId" value={a.id} />
              <SelectField name="employeeId" label="Employee" placeholder="Choose a person" required options={staff.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName} · ${e.employeeNo}` }))} />
              <div className="grid gap-3 sm:grid-cols-2">
                <DateField name="date" label="Date" defaultValue={today} />
                <SelectField name="terms" label="Letter terms" defaultValue={defaultTerms(a)} options={TERMS} />
              </div>
              <p className="text-[12px] text-slate-500">They&apos;ll see the handover letter on their dashboard and sign it there.</p>
            </ActionForm>
          </HrDrawer>
        ) : null}
        {a.assignedTo ? (
          <HrDrawer label="Take back" look="primary" icon={<HrIcon name="door" className="size-4" />} description={`${a.name} · from ${a.firstName ?? ""} ${a.lastName ?? ""}`} size="md">
            <ActionForm action={returnAssetAction} submitLabel="Take back and make return letter" successMessage="Taken back. The return acknowledgment is waiting for their signature.">
              <input type="hidden" name="assetId" value={a.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <DateField name="date" label="Return date" defaultValue={today} />
                <SelectField name="condition" label="Condition on return" defaultValue={a.condition} options={CONDITIONS.map((c) => ({ value: c, label: CONDITION_LABEL[c] }))} />
                <SelectField
                  name="after"
                  label="Then"
                  options={[
                    { value: "available", label: "Back in stock" },
                    { value: "repair", label: "Send for repair" },
                    { value: "retired", label: "Retire it" },
                  ]}
                />
                <TextField name="deduction" label="Recover from them (optional)" prefix="AED" inputMode="decimal" />
              </div>
              <TextField name="notes" label="Remarks" placeholder="e.g. Screen scratched, charger missing" />
            </ActionForm>
          </HrDrawer>
        ) : null}
        <HrDrawer label="Change status" icon={<HrIcon name="settings" className="size-4" />} description={`${a.name} · ${a.tag}`} size="md">
          <ActionForm action={assetStatusAction} submitLabel="Save status" successMessage="Status saved">
            <input type="hidden" name="assetId" value={a.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                name="status"
                label="New status"
                options={[
                  ...(a.status === "repair" ? [{ value: "available", label: a.assignedTo ? "Back from repair (to the holder)" : "Back in stock" }] : []),
                  ...(a.status === "lost" || a.status === "retired" ? [{ value: "available", label: "Back in stock" }] : []),
                  ...(a.status !== "repair" ? [{ value: "repair", label: "In repair" }] : []),
                  ...(a.status !== "lost" ? [{ value: "lost", label: "Lost / stolen" }] : []),
                  ...(a.status !== "retired" ? [{ value: "retired", label: "Retired" }] : []),
                ]}
              />
              <TextField name="vendor" label="Repair shop (repair)" />
              <TextField name="cost" label="Repair cost (repair)" prefix="AED" inputMode="decimal" />
              <TextField name="deduction" label="Recover from holder (lost)" prefix="AED" inputMode="decimal" />
            </div>
            <TextField name="note" label="Note" />
            <p className="text-[12px] text-slate-500">Repair keeps it with the holder. Lost or retired ends the assignment (no return letter).</p>
          </ActionForm>
        </HrDrawer>
        <HrDrawer label="Edit details" icon={<HrIcon name="pencil" className="size-4" />} title={`Edit ${a.name}`} size="lg">
          <ActionForm action={updateAssetAction} submitLabel="Save">
            <input type="hidden" name="id" value={a.id} />
            <AssetFields a={a} />
          </ActionForm>
          <div className="mt-6 border-t border-slate-100 pt-4">
            <ActionForm action={deleteAssetAction} submitLabel="Delete asset" submitVariant="danger" confirm={`Delete ${a.name}? Its history goes too; signed letters are kept on the people's records.`}>
              <input type="hidden" name="id" value={a.id} />
            </ActionForm>
          </div>
        </HrDrawer>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card className="p-5">
            <CardTitle icon="requests">Letters</CardTitle>
            {letters.length === 0 ? (
              <p className="text-[13px] text-slate-400">None yet. Giving the asset to someone makes the handover letter.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {letters.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                    <span>
                      <span className="font-semibold text-slate-800">{l.kind === "handover" ? "Handover letter" : "Return acknowledgment"}</span>
                      <span className="block text-[11px] text-slate-400">
                        {l.firstName} {l.lastName} · {fmtDate(l.createdAt.toISOString().slice(0, 10))}
                        {l.signedAt ? ` · signed ${fmtDate(l.signedAt.toISOString().slice(0, 10))}${l.signedWith === "upload" ? " (paper)" : ""}` : ""}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {l.status === "signed" ? <Pill tone="green">Signed</Pill> : <Pill tone="amber">Awaiting</Pill>}
                      <Link href={`/letters/${l.id}`} className="rounded-lg px-2 py-1 font-semibold text-blue-700 hover:bg-blue-50">
                        View
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {a.assignedTo && holderLetter?.status !== "signed" ? (
              <div className="mt-3">
                <HrDrawer label={holderLetter ? "Make the letter again" : "Make handover letter"} look="link" description="Replaces the unsigned handover letter, e.g. to use other terms." size="md">
                  <ActionForm action={reissueHandoverAction} submitLabel={holderLetter ? "Make it again" : "Make handover letter"} successMessage="Letter made">
                    <input type="hidden" name="assetId" value={a.id} />
                    <SelectField name="terms" label="Terms" defaultValue={defaultTerms(a)} options={TERMS} />
                  </ActionForm>
                </HrDrawer>
              </div>
            ) : null}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <CardTitle icon="clock">History</CardTitle>
            <ol className="space-y-3">
              {events.map((v) => (
                <li key={v.id} className="flex gap-3 text-[13px]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-slate-300" />
                  <span>
                    <span className="font-medium text-slate-800">
                      {EVENT_LABEL[v.kind] ?? v.kind}
                      {(v.kind === "assigned" || v.kind === "returned") && v.firstName ? ` ${v.firstName} ${v.lastName}` : ""}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {v.createdAt.toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                      {v.byName ? ` · ${v.byName}` : ""}
                      {v.vendor ? ` · ${v.vendor}` : ""}
                      {v.cost ? ` · cost ${aed(v.cost)}` : ""}
                      {v.deduction ? ` · recover ${aed(v.deduction)}` : ""}
                    </span>
                    {v.note ? <span className="block text-[12px] text-slate-600">{v.note}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          </Card>

        </div>
      </div>
    </div>
  );
}
