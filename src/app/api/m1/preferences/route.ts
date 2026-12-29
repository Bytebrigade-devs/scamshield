import { NextResponse } from "next/server";
import { parseM1Handoff } from "@/lib/m1-backend";
import { isSameOriginRequest, verifiedSessionUser } from "@/lib/session-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

type PreferenceRow = {
  user_id: string;
  interest: "messages" | "passwords" | "both";
  referral_code: string | null;
  handoff_created_at: string;
  updated_at: string;
};

/**
 * `GET /api/m1/preferences` — read the signed-in caller's saved Module 1 onboarding preference.
 * Enforces RLS via the caller's own verified session (`auth.db`).
 */
export async function GET(request: Request) {
  let auth: Awaited<ReturnType<typeof verifiedSessionUser>>;
  try {
    auth = await verifiedSessionUser(request);
  } catch {
    return json({ error: "Account service is not configured on this server." }, 503);
  }
  if (!auth) return json({ error: "Sign in required." }, 401);

  const { data, error } = await auth.db
    .from("m1_onboarding_preferences")
    .select("user_id, interest, referral_code, handoff_created_at, updated_at")
    .maybeSingle<PreferenceRow>();

  if (error) return json({ error: "Preferences could not be read." }, 502);
  if (!data) return json({ preference: null });
  if (data.user_id !== auth.user.id) return json({ error: "Preferences could not be read." }, 502);

  return json({
    preference: {
      interest: data.interest,
      referral: data.referral_code,
      handoffCreatedAt: data.handoff_created_at,
      updatedAt: data.updated_at,
    },
  });
}

/**
 * `POST /api/m1/preferences` — validate and persist `scamshield.m1.handoff.v1` after signup/login.
 * Also attempts one-time non-self referral attribution when `referral` is present.
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return json({ error: "Cross-origin submissions are forbidden." }, 403);
  }

  let auth: Awaited<ReturnType<typeof verifiedSessionUser>>;
  try {
    auth = await verifiedSessionUser(request);
  } catch {
    return json({ error: "Account service is not configured on this server." }, 503);
  }
  if (!auth) return json({ error: "Sign in required." }, 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send the onboarding handoff as JSON." }, 400);
  }

  const handoff = parseM1Handoff(body);
  if (!handoff) {
    return json({ error: "Onboarding handoff is invalid or expired." }, 400);
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await auth.db
    .from("m1_onboarding_preferences")
    .upsert(
      {
        user_id: auth.user.id,
        interest: handoff.interest,
        referral_code: handoff.referral,
        handoff_created_at: new Date(handoff.createdAt).toISOString(),
        updated_at: nowIso,
      },
      { onConflict: "user_id" },
    )
    .select("user_id, interest, referral_code, handoff_created_at, updated_at")
    .maybeSingle<PreferenceRow>();

  if (error || !data || data.user_id !== auth.user.id) {
    return json({ error: "Preferences could not be saved." }, 502);
  }

  let referralAttributed = false;
  if (handoff.referral) {
    const { error: refError } = await auth.db
      .from("m1_referral_attributions")
      .insert({
        referred_user_id: auth.user.id,
        referral_code: handoff.referral,
      });
    if (!refError) referralAttributed = true;
  }

  return json({
    preference: {
      interest: data.interest,
      referral: data.referral_code,
      handoffCreatedAt: data.handoff_created_at,
      updatedAt: data.updated_at,
    },
    referralAttributed,
  });
}
