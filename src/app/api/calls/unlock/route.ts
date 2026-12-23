import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { deviceFromRequest, unlockDevice } from "@/lib/services/calls";
import { answer, unauthorized } from "../respond";

const body = z.object({ code: z.string().min(4).max(20) });

/** The app opens its locked settings with an unlock code an admin made for this phone in the CRM. */
export async function POST(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  return answer(async () => {
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new DomainError("invalid_input");
    await unlockDevice(device, parsed.data.code);
    return { ok: true };
  });
}
