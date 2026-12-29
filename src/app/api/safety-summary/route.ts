import { NextResponse } from "next/server";
import { assembleSummary, type ScamLookup } from "@/features/safety-score/assemble";
import { createHistoryRoute } from "@/lib/scam-checker/boundary/history-route";
import type { M2SubscriptionDecision } from "@/lib/scam-checker/boundary/m2-entitlement-adapter";
import type { StoredHistoryEntry } from "@/lib/scam-checker/boundary/persistence-port";
import { getSubscriptionContext } from "@/lib/subscription-server";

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
 * Returns no score, no vault data and no message content. The browser supplies only its
 * bearer token.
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
  return response(
    assembleSummary({
      userId: context.user.id,
      emailConfirmed: Boolean(context.user.email_confirmed_at),
      scams,
      now: Date.now(),
    }),
  );
}
