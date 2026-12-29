import { NextResponse } from "next/server";
import { HISTORY_DAYS, SCORE_POLICY } from "@/features/safety-score/scoring";
import { verifiedUser } from "@/lib/subscription-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** `GET /api/safety-score/history` — the caller's own daily scores, read under row-level security. */
export async function GET(request: Request) {
  let auth: Awaited<ReturnType<typeof verifiedUser>>;
  try {
    auth = await verifiedUser(request);
  } catch {
    return response({ error: "Account service is not configured on this server." }, 503);
  }
  if (!auth) return response({ error: "Sign in required." }, 401);
  if (process.env.M6_SCORE_POLICY !== SCORE_POLICY) return response({ enabled: false, entries: [] });

  const since = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10);
  const { data, error } = await auth.db
    .from("m6_score_history")
    .select("score_date, score, complete, policy_version")
    .eq("user_id", auth.user.id)
    .gte("score_date", since)
    .order("score_date", { ascending: false });
  if (error) return response({ error: "Score history could not be read." }, 502);

  return response({
    enabled: true,
    entries: (data ?? []).map((row) => ({
      date: row.score_date,
      score: row.score,
      complete: row.complete,
      policyVersion: row.policy_version,
    })),
  });
}
