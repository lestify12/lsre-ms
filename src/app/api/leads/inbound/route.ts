import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { flushOutboundAfterResponse } from "@/lib/outbound";
import { intakeLead, LEAD_SOURCES, LEAD_TYPES } from "@/lib/services/lead-intake";
import { matchesSecret } from "@/lib/tokens";

/**
 * Inbound leads from portals, the website and ad platforms (through a connector such as Zapier or Make).
 * POST JSON with `Authorization: Bearer <LEAD_WEBHOOK_TOKEN>`. See docs/INTEGRATIONS.md for the fields.
 * A lead quoting one of our listing references goes to that listing's agent; otherwise to the team's pool.
 */
const body = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(40).optional(),
  email: z.email().max(200).optional(),
  source: z.enum(LEAD_SOURCES),
  type: z.enum(LEAD_TYPES).optional(),
  reference: z.string().trim().max(100).optional(),
  listing_reference: z.string().trim().max(40).optional(),
  team_id: z.uuid().optional(),
  budget_max: z.number().nonnegative().optional(),
  bedrooms: z.number().int().min(0).max(20).optional(),
  message: z.string().max(4000).optional(),
});

export async function POST(request: Request) {
  const auth = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!matchesSecret(auth, "LEAD_WEBHOOK_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
  }
  const b = parsed.data;
  if (!b.phone && !b.email) return NextResponse.json({ error: "invalid_input", issues: [{ path: "phone", message: "phone or email is required" }] }, { status: 422 });
  const teamId = b.team_id
    ? ((await getDb().selectFrom("teams").select("id").where("id", "=", b.team_id).executeTakeFirst())?.id ?? null)
    : null;
  const result = await getDb()
    .transaction()
    .execute((trx) =>
      intakeLead(
        trx,
        null,
        {
          name: b.name,
          phone: b.phone,
          email: b.email,
          source: b.source,
          type: b.type,
          reference: b.reference,
          listingReference: b.listing_reference,
          budgetMax: b.budget_max,
          bedrooms: b.bedrooms,
          message: b.message,
        },
        { teamId, mode: "auto" },
      ),
    );
  flushOutboundAfterResponse();
  return result.status === "duplicate"
    ? NextResponse.json({ status: "duplicate" }, { status: 200 })
    : NextResponse.json({ status: "created", lead_id: result.leadId }, { status: 201 });
}
