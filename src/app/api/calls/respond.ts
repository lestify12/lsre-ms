import "server-only";
import { NextResponse } from "next/server";
import { DomainError } from "@/lib/errors";

const STATUS: Record<string, number> = { not_found: 404, forbidden: 403, invalid_input: 400, file_too_large: 413, upload_failed: 409 };

/** JSON answers for the LSRE Calls phone app: never cached, errors as `{ error: code }`. */
export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function answer(run: () => Promise<unknown>) {
  try {
    return json(await run());
  } catch (e) {
    if (e instanceof DomainError) return json({ error: e.code }, STATUS[e.code] ?? 400);
    console.error(e);
    return json({ error: "server_error" }, 500);
  }
}

export const unauthorized = () => json({ error: "unauthorized" }, 401);
