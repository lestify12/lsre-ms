import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { pairDevice } from "@/lib/services/calls";
import { answer } from "../respond";

const body = z.object({ code: z.string().min(4).max(20), deviceName: z.string().max(100).default("Android phone") });

/** The LSRE Calls app pairs itself to a user with the code shown on the CRM's Calls page. */
export async function POST(request: Request) {
  return answer(async () => {
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new DomainError("invalid_input");
    return pairDevice(parsed.data.code, parsed.data.deviceName);
  });
}
