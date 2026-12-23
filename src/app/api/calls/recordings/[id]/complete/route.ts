import { after } from "next/server";
import { summarizeCall } from "@/lib/services/call-ai";
import { completeRecording, deviceFromRequest } from "@/lib/services/calls";
import { answer, unauthorized } from "../../../respond";

// Room for the call summary, which runs after the answer is sent.
export const maxDuration = 300;

/** The app has uploaded the recording: the CRM checks it, files the call on the client's lead, then summarises it. */
export async function POST(request: Request, ctx: RouteContext<"/api/calls/recordings/[id]/complete">) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  const { id } = await ctx.params;
  return answer(async () => {
    await completeRecording(device, id);
    // If this fails or times out, the 5-minute job tries again.
    after(() => summarizeCall(id).then(() => undefined));
    return { ok: true };
  });
}
