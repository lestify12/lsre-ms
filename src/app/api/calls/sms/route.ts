import { DomainError } from "@/lib/errors";
import { deviceFromRequest } from "@/lib/services/calls";
import { receiveSms, smsUploadSchema } from "@/lib/services/sms";
import { answer, unauthorized } from "../respond";

/** The app uploads text messages with clients (up to 100 at a time). Numbers that are not clients are dropped. */
export async function POST(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  return answer(async () => {
    const parsed = smsUploadSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new DomainError("invalid_input");
    return receiveSms(device, parsed.data);
  });
}
