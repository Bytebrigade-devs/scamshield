import type { QuotaBucket } from "./scam-checker/boundary/persistence-port";

/**
 * M4 — turn the gate's own quota buckets into numbers a person can read.
 *
 * Why this exists: `/api/check` enforces the monthly/trial allowance and the daily cap in
 * `checker_quota_buckets`, but nothing read those counters back, so the account page could show the
 * *ceiling* ("200 checks a month") and never the position ("41 used, 159 left"). A second calculation
 * of the same limits here would drift from the gate, so every number below is the bucket's own:
 * `completedCount` is what has been consumed, `reservedCount` is a check in flight.
 *
 * Deliberate rules:
 *   - A bucket whose window has ended is **not** reported as current usage. It reads as zero for the
 *     new window, and `resetsAt` stays null until a new bucket exists, so the page never shows
 *     yesterday's count as today's.
 *   - `remaining` subtracts both completed and in-flight checks, because a reservation already holds
 *     that headroom — the gate will refuse the next admission on the same arithmetic.
 *   - No limit configured (null) stays null: the gate refuses admission in that case, and printing a
 *     number here would invent one.
 */

export interface WindowUsage {
  used: number;
  inProgress: number;
  limit: number | null;
  remaining: number | null;
  resetsAt: string | null;
}

export type AllowanceKind = "trial" | "monthly";

/** The `limits` half of M2's entitlement decision; null when the caller has no active plan. */
export interface Limits {
  trialTotalChecks: number | null;
  monthlyChecks: number;
}

export function windowUsage(bucket: QuotaBucket | null, limit: number | null, now: number): WindowUsage {
  const current = bucket !== null && bucket.periodEnd > now ? bucket : null;
  const ceiling = current?.limitCount ?? limit;
  const used = current?.completedCount ?? 0;
  const inProgress = current?.reservedCount ?? 0;
  return {
    used,
    inProgress,
    limit: ceiling,
    remaining: ceiling === null ? null : Math.max(0, ceiling - used - inProgress),
    resetsAt: current === null ? null : new Date(current.periodEnd).toISOString(),
  };
}

/**
 * The allowance window that applies to this caller: a trial is anchored at first use, a paid plan runs
 * month steps from the subscription's start date (`windowEnd` is that window's end), and a caller with
 * no anchor falls back to calendar months. `entitlement.limits.trialTotalChecks` is how M2 already
 * distinguishes the two.
 */
export function allowanceUsage(
  trial: QuotaBucket | null,
  monthly: QuotaBucket | null,
  limits: Limits | null,
  now: number,
  windowEnd: number | null = null,
): { kind: AllowanceKind | null; usage: WindowUsage } {
  if (limits === null) return { kind: null, usage: windowUsage(null, null, now) };
  if (limits.trialTotalChecks !== null) {
    return { kind: "trial", usage: windowUsage(trial, limits.trialTotalChecks, now) };
  }
  const usage = monthly !== null
    ? windowUsage(monthly, limits.monthlyChecks, now)
    : windowUsage(null, limits.monthlyChecks, now);
  // No bucket yet in this window (the first check of a plan month has not run): still tell the person
  // when the window resets, because the anchored date is the whole point of the rule.
  if (usage.resetsAt === null && typeof windowEnd === "number" && Number.isFinite(windowEnd) && windowEnd > now) {
    return { kind: "monthly", usage: { ...usage, resetsAt: new Date(windowEnd).toISOString() } };
  }
  return { kind: "monthly", usage };
}
