import { notFound } from "next/navigation";
import { requireHrViewer } from "@/lib/hris/access";
import { Profile } from "../../../profile";

export const metadata = { title: "Employee Profile" };

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireHrViewer();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return <Profile viewer={viewer} id={id} />;
}
