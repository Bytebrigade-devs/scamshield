import { NextResponse } from "next/server";
import { generateServerReferralCode } from "@/lib/m1-backend";
import { verifiedSessionUser } from "@/lib/session-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

type ReferralRow = {
  code: string;
  owner_user_id: string;
  created_at: string;
};

/**
 * `GET /api/m1/referral` — return (or lazily create) the signed-in user's server-owned referral code.
 * Never returns referred users' identities; counts are derived strictly server-side.
 */
export async function GET(request: Request) {
  let auth: Awaited<ReturnType<typeof verifiedSessionUser>>;
  try {
    auth = await verifiedSessionUser(request);
  } catch {
    return json({ error: "Account service is not configured on this server." }, 503);
  }
  if (!auth) return json({ error: "Sign in required." }, 401);

  const { data: existing, error: readErr } = await auth.db
    .from("m1_referrals")
    .select("code, owner_user_id, created_at")
    .maybeSingle<ReferralRow>();

  if (readErr) return json({ error: "Referral code could not be read." }, 502);

  let row = existing;
  if (!row) {
    const code = generateServerReferralCode();
    const { data: created, error: insertErr } = await auth.db
      .from("m1_referrals")
      .insert({ code, owner_user_id: auth.user.id })
      .select("code, owner_user_id, created_at")
      .maybeSingle<ReferralRow>();
    if (insertErr || !created) {
      // Another tab may have created the code first.
      const { data: raced } = await auth.db
        .from("m1_referrals")
        .select("code, owner_user_id, created_at")
        .maybeSingle<ReferralRow>();
      if (!raced) return json({ error: "Referral code could not be created." }, 502);
      row = raced;
    } else {
      row = created;
    }
  }

  if (row.owner_user_id !== auth.user.id) {
    return json({ error: "Referral code could not be read." }, 502);
  }

  // Null (unknown) until migration 0002 is applied.
  const { data: signups, error: countErr } = await auth.db.rpc("m1_my_referral_signups");

  return json({
    referral: {
      code: row.code,
      createdAt: row.created_at,
      signups: countErr ? null : Number(signups),
    },
  });
}

export function POST() {
  return json({ error: "Use GET." }, 405);
}
