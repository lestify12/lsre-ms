import { requireHrViewer } from "@/lib/hris/access";
import { Profile } from "../../profile";
import { Card } from "../../ui";

export const metadata = { title: "My Profile" };

export default async function MyProfilePage() {
  const viewer = await requireHrViewer();
  if (!viewer.employeeId) {
    return (
      <Card className="mx-auto max-w-md p-8 text-center">
        <p className="text-lg font-semibold text-slate-900">No staff record yet</p>
        <p className="mt-1 text-sm text-slate-500">HR hasn&apos;t linked a staff record to your account. Please ask HR to add you.</p>
      </Card>
    );
  }
  return <Profile viewer={viewer} id={viewer.employeeId} />;
}
