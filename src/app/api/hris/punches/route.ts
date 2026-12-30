import { DomainError, toErrorCode } from "@/lib/errors";
import { ingestPunches } from "@/lib/services/hris-attendance";

/**
 * The office bridge (tools/zkteco-bridge) posts the fingerprint machine's people and punches here, with its machine
 * key as a Bearer token. Safe to repeat: punches already received are skipped.
 */
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  try {
    const body = await request.json().catch(() => null);
    if (!body) throw new DomainError("invalid_input");
    const result = await ingestPunches(token, body);
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const mapped = toErrorCode(err) ?? ((err as { name?: string })?.name === "ZodError" ? { code: "invalid_input" as const } : null);
    if (!mapped) {
      console.error("HRIS punches failed", err);
      return Response.json({ ok: false, error: "unexpected" }, { status: 500 });
    }
    return Response.json({ ok: false, error: mapped.code }, { status: mapped.code === "unauthorized" ? 401 : 400 });
  }
}
