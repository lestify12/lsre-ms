import { DomainError } from "@/lib/errors";
import { callReportSchema, deviceFromRequest, reportCall } from "@/lib/services/calls";
import { answer, unauthorized } from "../respond";

/**
 * The app reports a finished call. With a recording, the answer says where to upload it; the app then calls
 * /api/calls/recordings/{id}/complete.
 */
export async function POST(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  return answer(async () => {
    const parsed = callReportSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new DomainError("invalid_input");
    const origin = new URL(request.url).origin;
    return reportCall(device, parsed.data, (id) => `${origin}/api/calls/recordings/${id}/file`);
  });
}
