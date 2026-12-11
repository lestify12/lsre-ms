import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { canReachOwner } from "@/lib/services/access";
import { readDocument } from "@/lib/services/documents";

export async function GET(_request: Request, ctx: RouteContext<"/api/documents/[id]">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const doc = await readDocument(user, id, (type, ownerId, mode) => canReachOwner(user, type, ownerId, mode));
    return new NextResponse(new Uint8Array(doc.bytes), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof DomainError) return NextResponse.json({ error: err.code }, { status: 404 });
    throw err;
  }
}
