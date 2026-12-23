import { DomainError } from "@/lib/errors";
import { deviceFromRequest, MAX_RECORDING_BYTES, storeRecordingFile } from "@/lib/services/calls";
import { answer, unauthorized } from "../../../respond";

/** The recording, when this installation keeps files on its own disk (with S3 the app uploads to storage directly). */
export async function PUT(request: Request, ctx: RouteContext<"/api/calls/recordings/[id]/file">) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  const { id } = await ctx.params;
  return answer(async () => {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_RECORDING_BYTES) throw new DomainError("file_too_large");
    await storeRecordingFile(device, id, Buffer.from(await request.arrayBuffer()));
    return { ok: true };
  });
}
