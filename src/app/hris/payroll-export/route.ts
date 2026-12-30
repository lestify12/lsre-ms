import { DomainError } from "@/lib/errors";
import { getHrViewer } from "@/lib/hris/access";
import { PAYROLL_ON } from "@/lib/hris/rules";
import { payrollCsv } from "@/lib/services/hris-payroll";

export async function GET(req: Request) {
  if (!PAYROLL_ON) return new Response("Not found", { status: 404 });
  const viewer = await getHrViewer();
  if (!viewer) return new Response("Sign in first", { status: 401 });
  const m = new URL(req.url).searchParams.get("m") ?? "";
  const match = m.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match) return new Response("Invalid month", { status: 400 });
  try {
    const csv = await payrollCsv(viewer, Number(match[1]), Number(match[2]));
    return new Response(`\uFEFF${csv}`, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="payroll-${m}.csv"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof DomainError && e.code === "forbidden") return new Response("No access", { status: 403 });
    throw e;
  }
}
