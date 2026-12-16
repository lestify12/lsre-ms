import { after, NextResponse } from "next/server";
import { flushOutboundAfterResponse } from "@/lib/outbound";
import { metaVerifyToken, processMetaLead, recordLeadgen, validMetaSignature, type LeadgenChange } from "@/lib/services/meta-leads";

/**
 * Meta Lead Ads webhook (set up in Admin → Meta lead ads).
 * GET: Meta checks the address once, with the verify token shown on that screen.
 * POST: Meta announces new leads (signed with the App secret); each is read from Meta and becomes a CRM lead.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const token = await metaVerifyToken();
  if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token && q.get("hub.challenge")) {
    return new NextResponse(q.get("hub.challenge"), { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}

type Payload = { object?: string; entry?: { changes?: { field?: string; value?: LeadgenChange }[] }[] };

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
  const changes = (payload.entry ?? []).flatMap((e) => (e.changes ?? []).filter((c) => c.field === "leadgen" && c.value).map((c) => c.value!));
  const fresh = await recordLeadgen(changes);
  // Answer Meta at once; read the leads right after. Any that fail are retried by the frequent job.
  if (fresh.length) {
    after(async () => {
      for (const id of fresh) await processMetaLead(id);
    });
    flushOutboundAfterResponse();
  }
  return NextResponse.json({ received: fresh.length });
}
