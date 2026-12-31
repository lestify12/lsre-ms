import Link from "next/link";
import { addCrmUsersAction, giveStaffAccountAction, setStaffAccountActiveAction } from "@/actions/hris";
import { ActionForm, SelectField, TextField } from "@/components/form";
import { getDb } from "@/lib/db";
import { requireHrViewer } from "@/lib/hris/access";
import { HR_ROLE_LABEL, hrCan, type HrRole } from "@/lib/hris/rules";
import { listAccounts } from "@/lib/services/hris";
import { createDeviceAction, revokeDeviceAction } from "@/actions/hris-attendance";
import { HrDrawer } from "../../hr-drawer";
import { HrIcon } from "../../icons";
import { MachineLinks } from "../../machine-links";
import { listDevices, unlinkedDeviceUsers } from "@/lib/services/hris-attendance";
import { Card, CardTitle, Empty, NoAccess, Pill, RolePill } from "../../ui";

export const metadata = { title: "Settings" };

const CRM_ROLE: Record<string, string> = {
  admin: "CRM admin",
  management: "Management",
  sales_manager: "Sales manager",
  agent: "Agent",
  listing_coordinator: "Listing coordinator",
  finance: "Finance",
  compliance: "Compliance",
  marketing_manager: "Marketing manager",
  marketing_agent: "Marketing agent",
  staff: "HRIS only",
};

export default async function SettingsPage() {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "manageAccounts")) return <NoAccess />;
  const [accounts, noAccount, devices, deviceUsers, noDevice] = await Promise.all([
    listAccounts(viewer),
    getDb().selectFrom("hrEmployees").select(["id", "firstName", "lastName", "email"]).where("userId", "is", null).where("status", "!=", "terminated").orderBy("firstName").execute(),
    listDevices(),
    unlinkedDeviceUsers(),
    getDb().selectFrom("hrEmployees").select(["id", "firstName", "lastName"]).where("deviceUserId", "is", null).where("status", "!=", "terminated").orderBy("firstName").execute(),
  ]);
  const unlinked = accounts.filter((a) => a.isActive && !a.employeeId).length;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <CardTitle icon="users">Staff records from the CRM</CardTitle>
          <p className="mb-4 text-[13px] text-slate-500">
            Everyone who signs in to the CRM can use the HRIS with the same account. Make a staff record for each CRM user who doesn&apos;t have one yet ({unlinked} now), then fill in their details.
          </p>
          <ActionForm action={addCrmUsersAction} submitLabel="Add records for CRM users" />
        </Card>
        <Card className="p-5">
          <CardTitle icon="userPlus">Give HRIS access</CardTitle>
          <p className="mb-4 text-[13px] text-slate-500">For staff who don&apos;t use the CRM (office, admin, drivers…). They sign in at this address with a code sent to their email.</p>
          {noAccount.length === 0 ? (
            <Empty>Every staff record already has a sign-in.</Empty>
          ) : (
            <HrDrawer label="Give access" look="primary" icon={<HrIcon name="userPlus" className="size-4" />} title="Give HRIS access" description="They sign in at this address with a code sent to their email." size="md">
              <ActionForm action={giveStaffAccountAction} submitLabel="Give access">
                <SelectField name="employeeId" label="Employee" required placeholder="Choose…" options={noAccount.map((e) => ({ value: e.id, label: `${e.firstName} ${e.lastName}`.trim() }))} />
                <TextField name="email" label="Their work email" type="email" required />
              </ActionForm>
            </HrDrawer>
          )}
        </Card>
      </div>

      <Card className="p-5">
        <CardTitle aside={<span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">{accounts.length}</span>}>Login Accounts</CardTitle>
        <p className="-mt-2 mb-4 text-xs text-slate-400">CRM users and their CRM roles are managed in the CRM (Admin → Users). HRIS access is set on each staff record.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-[13px]">
            <thead>
              <tr className="text-left text-[11px] tracking-wide text-slate-400 uppercase">
                <th className="py-2 font-semibold">Account</th>
                <th className="py-2 font-semibold">Uses</th>
                <th className="py-2 font-semibold">HRIS access</th>
                <th className="py-2 font-semibold">Staff record</th>
                <th className="py-2 font-semibold">Status</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accounts.map((a) => (
                <tr key={a.id} className={a.isActive ? "" : "text-slate-400"}>
                  <td className="py-2.5">
                    <span className="block font-semibold text-slate-800">{a.fullName}</span>
                    <span className="block text-xs text-slate-400">{a.email}</span>
                  </td>
                  <td className="py-2.5">{CRM_ROLE[a.role] ?? a.role}</td>
                  <td className="py-2.5">{a.role === "admin" ? <Pill tone="blue">IT Head (CRM admin)</Pill> : a.hrRole ? <RolePill role={a.hrRole as HrRole} /> : <span className="text-slate-400">{HR_ROLE_LABEL.employee}</span>}</td>
                  <td className="py-2.5">
                    {a.employeeId ? (
                      <Link href={`/employees/${a.employeeId}`} className="font-medium text-blue-700 hover:underline">
                        {a.employeeNo}
                      </Link>
                    ) : (
                      <span className="text-slate-400">None</span>
                    )}
                  </td>
                  <td className="py-2.5">{a.isActive ? <Pill tone="green" dot>Active</Pill> : <Pill tone="slate">Off</Pill>}</td>
                  <td className="py-1.5 text-right">
                    {a.role === "staff" && a.id !== viewer.id ? (
                      <ActionForm action={setStaffAccountActiveAction} inline submitLabel={a.isActive ? "Turn off" : "Turn on"} submitVariant="ghost" confirm={a.isActive ? `Turn off sign-in for ${a.fullName}?` : undefined}>
                        <input type="hidden" name="userId" value={a.id} />
                        <input type="hidden" name="active" value={a.isActive ? "0" : "1"} />
                      </ActionForm>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="scroll-mt-20 p-5">
        <span id="machine" />
        <CardTitle
          icon="fingerprint"
          aside={
            <HrDrawer label="Make a key" look="primary" icon={<HrIcon name="plus" className="size-4" />} title="Make a machine key" description="The key is shown once: copy it into the bridge's settings on the office computer." size="md">
              <ActionForm action={createDeviceAction} submitLabel="Make a key">
                <TextField name="name" label="Machine name" placeholder="Main entrance" required />
              </ActionForm>
            </HrDrawer>
          }
        >
          Fingerprint machine
        </CardTitle>
        <p className="mb-4 text-[13px] text-slate-500">
          The machine is on the office network, so a small program on an office computer (the bridge, in <code className="text-[12px]">tools/zkteco-bridge</code>) reads it every
          2 minutes and sends the punches here. Make a key for it and put the key in the bridge&apos;s settings.
        </p>
        <div>
          <div className="space-y-2">
            {devices.length === 0 ? (
              <Empty>No machine linked yet.</Empty>
            ) : (
              devices.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3 py-2 text-[13px]">
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-800">
                      {d.name} {d.serial ? <span className="font-normal text-slate-400">· {d.serial}</span> : null}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {d.revokedAt
                        ? "Key turned off"
                        : d.lastSyncAt
                          ? `Last update ${d.lastSyncAt.toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                          : "Waiting for the bridge"}
                      {d.lastError && !d.revokedAt ? ` · Problem: ${d.lastError}` : ""}
                    </span>
                  </span>
                  {d.revokedAt ? null : (
                    <ActionForm action={revokeDeviceAction} submitLabel="Turn off key" submitVariant="ghost" confirm={`Turn off the key for ${d.name}? The bridge will stop sending until it has a new key.`}>
                      <input type="hidden" name="id" value={d.id} />
                    </ActionForm>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
        <div className="mt-5 border-t border-slate-100 pt-4 empty:hidden">
          <MachineLinks users={deviceUsers} people={noDevice} />
        </div>
      </Card>
    </div>
  );
}
