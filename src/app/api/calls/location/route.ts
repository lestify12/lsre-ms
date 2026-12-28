import { DomainError } from "@/lib/errors";
import { deviceFromRequest } from "@/lib/services/calls";
import { locationUploadSchema, receiveLocations } from "@/lib/services/location";
import { answer, unauthorized } from "../respond";

/** The app sends the phone's positions (up to 200 at a time). Only points in working hours are kept. */
export async function POST(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  return answer(async () => {
    const parsed = locationUploadSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new DomainError("invalid_input");
    return receiveLocations(device, parsed.data);
  });
}
