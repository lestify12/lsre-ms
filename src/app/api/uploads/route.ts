import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, prepareDirectUploads } from "@/lib/uploads";

const body = z.object({
  files: z
    .array(z.object({ name: z.string().max(500), type: z.string().max(200), size: z.number().int().positive() }))
    .min(1)
    .max(MAX_UPLOAD_FILES),
});

/**
 * Asked by forms before they are sent: where to upload each chosen file directly. `{ direct: false }` means
 * this installation takes files with the form (local storage), so the browser sends them as usual.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  if (parsed.data.files.some((f) => f.size > MAX_UPLOAD_BYTES)) {
    return NextResponse.json({ error: "file_too_large" }, { status: 413 });
  }
  const uploads = await prepareDirectUploads(user.id, parsed.data.files);
  if (!uploads) return NextResponse.json({ direct: false });
  return NextResponse.json({ direct: true, uploads }, { headers: { "Cache-Control": "no-store" } });
}
