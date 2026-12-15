import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors";
import { canReachOwner } from "@/lib/services/access";
import { readDocument } from "@/lib/services/documents";
import { fileResponse } from "@/lib/storage";

export async function GET(_request: Request, ctx: RouteContext<"/api/documents/[id]">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const doc = await readDocument(user, id, (type, ownerId, mode) => canReachOwner(user, type, ownerId, mode));
    return await fileResponse({
      key: doc.storageKey,
      encrypted: doc.isSensitive,
      mimeType: doc.mimeType,
      fileName: doc.fileName,
      cacheControl: "private, no-store",
    });
  } catch (err) {
    if (err instanceof DomainError) return NextResponse.json({ error: err.code }, { status: 404 });
    throw err;
  }
}
