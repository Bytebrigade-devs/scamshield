import { NextResponse } from "next/server";
import { parseM1Event } from "@/lib/m1-backend";
import { isSameOriginRequest } from "@/lib/session-auth";
import { subscriptionWriter } from "@/lib/subscription-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `POST /api/m1/events` — allowlisted, PII-free anonymous funnel event ingestion.
 * Never returns personal data and never blocks the user funnel if database configuration is absent.
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return json({ error: "Cross-origin event submissions are forbidden." }, 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON event payload." }, 400);
  }

  const parsed = parseM1Event(body);
  if (!parsed) {
    return json({ error: "Unsupported funnel event shape." }, 400);
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ accepted: true, persisted: false }, 202);
  }

  try {
    const db = subscriptionWriter();
    const { error } = await db.from("m1_funnel_events").insert({
      event_name: parsed.name,
      step: parsed.step,
      variant: parsed.variant,
      placement: parsed.placement,
      has_referral: parsed.hasReferral,
    });
    if (error) {
      return json({ accepted: true, persisted: false }, 202);
    }
    return json({ accepted: true, persisted: true }, 201);
  } catch {
    return json({ accepted: true, persisted: false }, 202);
  }
}

export function GET() {
  return json({ error: "Use POST." }, 405);
}
