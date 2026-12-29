import { NextResponse } from "next/server";
import { assembleSummary, type ScamLookup } from "@/features/safety-score/assemble";
import { applyScore, SCORE_POLICY } from "@/features/safety-score/scoring";
import type { SafetySummary } from "@/features/safety-score/model";
import { createHistoryRoute } from "@/lib/scam-checker/boundary/history-route";
import type { M2SubscriptionDecision } from "@/lib/scam-checker/boundary/m2-entitlement-adapter";
import type { StoredHistoryEntry } from "@/lib/scam-checker/boundary/persistence-port";
import { getSubscriptionContext, subscriptionWriter } from "@/lib/subscription-server";

import { selection } from "../feedback-support";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Reads through M4's own history admission rules, keyed only by the verified session. */
async function latestCheck(session: M2SubscriptionDecision, userId: string): Promise<ScamLookup> {
  if (selection.mode !== "durable") return { kind: "not-durable" };
  const { persistence } = selection;
  const history = createHistoryRoute({
    resolveDecision: () => session,
    listOwned: (subjectKey, now) => persistence.history.listOwned(subjectKey, now),
  });
  try {
    const result = await history({ method: "GET", session });
    // M4 refuses history to a verified user with no subscription. That is not a failure.
    if (result.status === 403) return { kind: "no-access" };
    if (result.status !== 200) return { kind: "error" };
    const [latest] = (result.body as { entries: StoredHistoryEntry[] }).entries;
    if (!latest) return { kind: "none" };
    const check = await persistence.checks.getOwned(latest.checkId, userId, Date.now());
    if (!check) return { kind: "none" };
    return {
      kind: "found",
      createdAt: check.createdAt,
      analysisStatus: check.analysisStatus,
      analysisMode: check.analysisMode,
    };
  } catch {
    return { kind: "error" };
  }
}

/**
 * `GET /api/safety-summary` — the signed-in caller's own M6 source summary (draft contract).
 *
 * Returns no vault data and no message content. A score is calculated and recorded only when
 * the server sets `M6_SCORE_POLICY`. The browser supplies only its bearer token.
 */
export async function GET(request: Request) {
  let context;
  try {
    context = await getSubscriptionContext(request);
  } catch {
    return response({ error: "Account service is not configured on this server." }, 503);
  }
  if (context.kind === "unauthenticated") return response({ error: "Sign in required." }, 401);
  if (context.kind !== "verified") return response({ error: "Your account could not be read. Try again." }, 502);

  const scams = await latestCheck(context, context.user.id);
  const now = Date.now();
  const summary = assembleSummary({
    userId: context.user.id,
    emailConfirmed: Boolean(context.user.email_confirmed_at),
    scams,
    now,
  });
  if (process.env.M6_SCORE_POLICY !== SCORE_POLICY) return response(summary);

  const scored = applyScore(summary, now);
  if (scored.aggregate.value !== null) await recordScore(context.user.id, scored);
  return response(scored);
}

/** History is best effort: a storage fault must not hide the score itself. */
async function recordScore(userId: string, summary: SafetySummary) {
  try {
    const { error } = await subscriptionWriter().rpc("m6_record_score", {
      p_user_id: userId,
      p_score: summary.aggregate.value,
      p_complete: summary.sources.every((s) => s.state === "current"),
      p_policy: SCORE_POLICY,
    });
    if (error) console.error("M6 score history was not saved.");
  } catch {
    console.error("M6 score history is not configured.");
  }
}
