import { completeRecording, deviceFromRequest } from "@/lib/services/calls";
import { answer, unauthorized } from "../../../respond";

/** The app has uploaded the recording: the CRM checks it and files the call on the client's lead. */
export async function POST(request: Request, ctx: RouteContext<"/api/calls/recordings/[id]/complete">) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  const { id } = await ctx.params;
  return answer(async () => {
    await completeRecording(device, id);
    return { ok: true };
  });
}
