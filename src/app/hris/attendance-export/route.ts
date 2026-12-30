import { getHrViewer } from "@/lib/hris/access";
import { hrCan } from "@/lib/hris/rules";
import { attendanceCsv } from "@/lib/services/hris-attendance";

/** Attendance CSV for HR and management: /attendance-export?from=YYYY-MM-DD&to=YYYY-MM-DD (up to 3 months). */
export async function GET(request: Request) {
  const viewer = await getHrViewer();
  if (!viewer || !hrCan(viewer, "seeEmployees")) return new Response("Not allowed", { status: 403 });
  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  try {
    const csv = await attendanceCsv(viewer, from, to);
    return new Response(`\uFEFF${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="attendance_${from}_to_${to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Choose a From and To date, at most 3 months apart.", { status: 400 });
  }
}
