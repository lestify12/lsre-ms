import { DomainError } from "@/lib/errors";
import { deviceFromRequest } from "@/lib/services/calls";
import { matchClients, smsMatchSchema } from "@/lib/services/sms";
import { answer, unauthorized } from "../../respond";

/**
 * The app asks which of its text-message numbers are clients, sending only a hash of each number's last 9 digits.
 * It then uploads the messages with those numbers alone.
 */
export async function POST(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  return answer(async () => {
    const parsed = smsMatchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new DomainError("invalid_input");
    return { clients: await matchClients(parsed.data.hashes) };
  });
}
