import Link from "next/link";
import { createAssetAction } from "@/actions/hris-assets";
import { ActionForm } from "@/components/form";
import { requireHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { AssetFields } from "../../../asset-ui";
import { HrIcon } from "../../../icons";
import { Card, CardTitle, NoAccess } from "../../../ui";

export const metadata = { title: "Add asset" };

export default async function NewAssetPage() {
  const viewer = await requireHrViewer();
  if (!hrCan(viewer, "manageAssets")) return <NoAccess />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/assets" className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
        <HrIcon name="arrowLeft" className="size-4" /> Back to assets
      </Link>
      <Card className="p-5">
        <CardTitle icon="plus">Add asset</CardTitle>
        <ActionForm action={createAssetAction} submitLabel="Add asset">
          <AssetFields />
        </ActionForm>
      </Card>
    </div>
  );
}
