import { after, NextResponse } from "next/server";
import { flushOutboundAfterResponse } from "@/lib/outbound";
import { metaVerifyToken, processMetaLead, recordLeadgen, validMetaSignature, type LeadgenChange } from "@/lib/services/meta-leads";
import { handleDm, handleWhatsApp, type MessagingEvent, type WaChangeValue } from "@/lib/services/social-funnel";

/**
 * Meta Lead Ads webhook (set up in Admin → Meta lead ads).
 * GET: Meta checks the address once, with the verify token shown on that screen.
 * POST (signed with the App secret), by object:
 * - page: new lead form leads ("leadgen") and Messenger messages;
 * - instagram: Instagram DMs;
 * - whatsapp_business_account: WhatsApp messages and delivery updates for the company number.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const token = await metaVerifyToken();
  if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token && q.get("hub.challenge")) {
    return new NextResponse(q.get("hub.challenge"), { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}

type Payload = {
  object?: string;
  entry?: { id?: string; changes?: { field?: string; value?: unknown }[]; messaging?: MessagingEvent[] }[];
};

export async function POST(request: Request) {
  const raw = await request.text();
  if (!(await validMetaSignature(raw, request.headers.get("x-hub-signature-256")))) {
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  }
  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const entries = payload.entry ?? [];
  if (payload.object === "whatsapp_business_account") {
    const values = entries.flatMap((e) => (e.changes ?? []).filter((c) => c.field === "messages" && c.value).map((c) => c.value as WaChangeValue));
    // Stored before answering, so Meta's retry of an unanswered call finds them already saved.
    let received = 0;
    for (const v of values) received += await handleWhatsApp(v);
    if (received) flushOutboundAfterResponse();
    return NextResponse.json({ received });
  }
  const changes = entries.flatMap((e) => (e.changes ?? []).filter((c) => c.field === "leadgen" && c.value).map((c) => c.value as LeadgenChange));
  const fresh = await recordLeadgen(changes);
  const dms = entries.flatMap((e) => (e.messaging ?? []).map((ev) => ({ entryId: String(e.id ?? ""), ev })));
  // Answer Meta at once; read the leads and answer DMs right after. Lead reads that fail are retried by the frequent job.
  if (fresh.length || dms.length) {
    after(async () => {
      for (const id of fresh) await processMetaLead(id);
      for (const d of dms) await handleDm(payload.object ?? "page", d.entryId, d.ev).catch(() => undefined);
    });
    flushOutboundAfterResponse();
  }
  return NextResponse.json({ received: fresh.length + dms.length });
}
