import { demoBand, type SafetySummary } from "./model.ts";

/** Draft policy chosen by the M6 owner on 29 December 2026. Off until the team approves it. */
export const SCORE_POLICY = "m6-draft-v1";
export const POINTS = { account: 30, passwords: 40, scams: 30 } as const;
export const RECENT_CHECK_DAYS = 30;
export const HISTORY_DAYS = 90;

export interface Score {
  value: number;
  /** False when a source is missing; its points count as zero. */
  complete: boolean;
}

/** Null when a source failed or is stale, so a temporary fault is never recorded as a low score. */
export function scoreSummary(summary: SafetySummary, now: number): Score | null {
  if (summary.sources.some((s) => s.state === "error" || s.state === "stale")) return null;
  const source = (id: string) => summary.sources.find((s) => s.id === id)!;
  let value = 0;
  if (source("account").metrics.emailConfirmed === true) value += POINTS.account;
  // Password points stay at zero: no password data reaches M6 yet, and its formula is undecided.
  const attempt = source("scams").evidence?.latest_attempt;
  if (
    source("scams").state === "current" &&
    attempt &&
    attempt.analysis_status !== "unavailable" &&
    now - Date.parse(attempt.occurred_at) <= RECENT_CHECK_DAYS * 86400000
  )
    value += POINTS.scams;
  return { value, complete: summary.sources.every((s) => s.state === "current") };
}

/** Put the draft score on the envelope. Without a score the summary is returned unchanged. */
export function applyScore(summary: SafetySummary, now: number): SafetySummary {
  const score = scoreSummary(summary, now);
  if (!score) return summary;
  return {
    ...summary,
    policy: { status: "approved", version: SCORE_POLICY },
    // No band on an incomplete score: a label such as "Fair" would overstate what is known.
    aggregate: { value: score.value, band: score.complete ? demoBand(score.value) : null },
    sources: summary.sources.map((s) => ({ ...s, scoringEligible: s.state === "current" })),
  };
}
