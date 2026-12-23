import { getDb } from "@/lib/db";
import { deviceFromRequest } from "@/lib/services/calls";
import { answer, unauthorized } from "../respond";

/** The app checks it is still paired (a phone unpaired in the CRM gets 401 and asks to pair again). */
export async function GET(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  return answer(async () => {
    const user = await getDb().selectFrom("users").select("fullName").where("id", "=", device.userId).executeTakeFirstOrThrow();
    return { userName: user.fullName, deviceName: device.name };
  });
}
