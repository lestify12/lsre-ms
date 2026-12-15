import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runDailyJobs, runFrequentJobs } from "@/lib/jobs";
import { runMailProbe } from "@/lib/mail-probe";

// The jobs touch many rows; allow them up to 5 minutes (the Vercel Pro default).
export const maxDuration = 300;

// mailcheck: temporary connection test to the mail server (see mail-probe.ts).
const JOBS = { frequent: runFrequentJobs, daily: runDailyJobs, mailcheck: runMailProbe } as const;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Background jobs for hosting without a scheduler process: Vercel Cron calls /api/cron/daily (vercel.json) and
 * Supabase's pg_cron calls /api/cron/frequent every 5 minutes (Vercel's free plan allows daily jobs only). Both
 * send `Authorization: Bearer <CRON_SECRET>`; without CRON_SECRET set, the route is closed.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/cron/[job]">) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { job } = await ctx.params;
  const run = JOBS[job as keyof typeof JOBS];
  if (!run) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const summary = await run();
  console.log(JSON.stringify(summary));
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}
