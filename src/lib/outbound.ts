import "server-only";
import { after } from "next/server";
import { sendPendingMail } from "./mail";
import { deliverPendingPush } from "./notifications";

/** Sends what a request queued (email, push) once the response is out. Jobs retry anything this misses. */
export function flushOutboundAfterResponse() {
  after(async () => {
    try {
      await Promise.all([deliverPendingPush(20), sendPendingMail(20)]);
    } catch (err) {
      console.error("Sending queued email or push failed; the frequent job will retry", err);
    }
  });
}
