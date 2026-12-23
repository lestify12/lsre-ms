import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";

/** The LSRE Calls Android app. Only admins download it: they set the phones up. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const bytes = await readFile(path.join(process.cwd(), "apps", "lsre-calls.apk"));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="lsre-calls.apk"',
      "Cache-Control": "private, no-store",
    },
  });
}
