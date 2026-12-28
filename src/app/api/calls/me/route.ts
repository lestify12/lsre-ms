import { getDb } from "@/lib/db";
import { deviceFromRequest, reportHealth, type DeviceHealth } from "@/lib/services/calls";
import { reportSmsAccess } from "@/lib/services/sms";
import { locationSchedule, reportLocationAccess } from "@/lib/services/location";
import { answer, unauthorized } from "../respond";

const HEALTH: DeviceHealth[] = ["ok", "no_access", "no_folder"];

/**
 * The app checks it is still paired (a phone unpaired in the CRM gets 401) and reports, in `?health=`, whether it
 * still has call access and a recordings folder, so admins see a phone an agent has tampered with.
 */
export async function GET(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return unauthorized();
  return answer(async () => {
    const params = new URL(request.url).searchParams;
    const health = params.get("health");
    if (HEALTH.includes(health as DeviceHealth)) await reportHealth(device, health as DeviceHealth);
    // App 1.8 and later: whether it may read text messages.
    const sms = params.get("sms");
    if (sms === "on" || sms === "off") await reportSmsAccess(device, sms === "on");
    // App 1.9 and later: whether it may use the phone's location, and in the background.
    const location = params.get("location");
    if (location === "on" || location === "off" || location === "background_off") await reportLocationAccess(device, location);
    const user = await getDb().selectFrom("users").select("fullName").where("id", "=", device.userId).executeTakeFirstOrThrow();
    return { userName: user.fullName, deviceName: device.name, sms: true, location: await locationSchedule() };
  });
}
