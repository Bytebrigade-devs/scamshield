import { NextResponse } from "next/server";
import { allowanceUsage, windowUsage } from "@/lib/usage-read";
import { getSubscriptionContext } from "@/lib/subscription-server";
import { planStartWindow } from "@/lib/scam-checker/boundary/allowance-window";

import { selection } from "../feedback-support";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `GET /api/usage` — the caller's own check counts for the current windows.
 *
 * The counts are the ones the gate itself wrote (`checker_quota_buckets`), read with the server's
 * durable store and keyed by the **verified session's** uuid — never by anything the browser sends.
 * The limits come from M2's entitlement decision for the same caller, so the ceiling and the counter
 * are the two values `/api/check` uses.
 *
 * Honest states, no invented numbers:
 *   - no valid session → 401;
 *   - the entitlement lookup failed → 502;
 *   - `M4_DURABLE_STORE` is not selecting the durable store → 200 `{available:false}` — the in-memory
 *     store is per process, so reporting its counters would be a number that means nothing;
 *   - a counting error → 502, with no totals in the body.
 */
export async function GET(request: Request) {
  let context;
  try {
    context = await getSubscriptionContext(request);
  } catch {
    return response({ error: "Account service is not configured on this server." }, 503);
  }
  if (context.kind === "unauthenticated") return response({ error: "Sign in required." }, 401);
  if (context.kind !== "verified") return response({ error: "Your plan could not be read. Try again." }, 502);

  if (selection.mode !== "durable") {
    return response({ usage: { available: false, reason: "not-durable" } });
  }

  const subjectKey = context.user.id;
  const now = Date.now();
  // The paid monthly window is anchored at the subscription's start date (owner instruction, 1 Dec 2026),
  // so the page must read the bucket for THAT window — not "the newest monthly bucket", which could be a
  // leftover calendar-month row from before the rule changed. No anchor → calendar behaviour, unchanged.
  const startedAt = typeof context.subscription?.started_at === "string"
    ? Date.parse(context.subscription.started_at)
    : Number.NaN;
  const limits = context.entitlement.limits ?? null;
  const anchored = limits !== null && limits.trialTotalChecks === null && Number.isFinite(startedAt) && startedAt <= now;
  const window = anchored ? planStartWindow(startedAt, now) : null;
  try {
    const [daily, trial, monthly] = await Promise.all([
      selection.persistence.quota.latestBucket({ subjectKey, periodKind: "daily" }),
      window !== null
        ? Promise.resolve(null)
        : selection.persistence.quota.latestBucket({ subjectKey, periodKind: "trial" }),
      window !== null
        ? selection.persistence.quota.getBucket({ subjectKey, periodKind: "monthly", periodStart: window.start })
        : selection.persistence.quota.latestBucket({ subjectKey, periodKind: "monthly" }),
    ]);
    return response({
      usage: {
        available: true,
        asOf: new Date(now).toISOString(),
        daily: windowUsage(daily, limits?.dailyChecks ?? null, now),
        allowance: allowanceUsage(trial, monthly, limits, now, window?.end ?? null),
      },
    });
  } catch {
    return response({ error: "Your check usage could not be read. Try again." }, 502);
  }
}

export function POST() {
  return response({ error: "Use GET." }, 405);
}
