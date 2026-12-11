import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { downloadContactExport } from "@/lib/services/exports";

/** Downloads an approved contacts export, once. */
export async function GET(_request: Request, ctx: RouteContext<"/api/exports/[id]">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const file = await downloadContactExport(user, id);
    return new NextResponse(file.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${file.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (err instanceof DomainError) return NextResponse.json({ error: err.code }, { status: err.code === "not_found" ? 404 : 409 });
    throw err;
  }
}
