import { buildScamActivityEvidence } from "../../lib/scam-checker/boundary/activity-evidence.ts";
import type { SafetySummary, SourceSummary } from "./model.ts";

/** What the server could learn about the caller's latest retained M4 check. */
export type ScamLookup =
  | {
      kind: "found";
      createdAt: number;
      analysisStatus: string;
      analysisMode: string;
    }
  | { kind: "none" }
  | { kind: "no-access" }
  | { kind: "not-durable" }
  | { kind: "error" };

/** View refresh deadline only. It is not an approved freshness rule. */
export const VIEW_TTL_MS = 5 * 60 * 1000;

const reasons = {
  none: "no_retained_evidence",
  "no-access": "source_unavailable",
  "not-durable": "not_implemented",
  error: "source_unavailable",
} as const;
const explanations = {
  found:
    "Latest retained check only. Processing evidence is not proof of protective behaviour.",
  none: "No retained check is available. This does not mean you are safe.",
  "no-access": "Scam check history needs a subscription or trial.",
  "not-durable": "Check history is not stored durably on this server.",
  error: "Scam check evidence could not be read. Try again later.",
};

function scamSource(userId: string, lookup: ScamLookup, asOf: string): SourceSummary {
  const found =
    lookup.kind === "found"
      ? buildScamActivityEvidence({
          subjectRef: userId,
          asOf,
          availability: "available",
          latestAttempt: {
            occurredAt: new Date(lookup.createdAt).toISOString(),
            analysisStatus: lookup.analysisStatus,
            analysisMode: lookup.analysisMode,
          },
        })
      : null;
  const kind = lookup.kind === "found" && !found ? "error" : lookup.kind;
  const evidence =
    found ??
    buildScamActivityEvidence({
      subjectRef: userId,
      asOf,
      availability: "unavailable",
      unavailableReason: reasons[kind === "found" ? "error" : kind],
    });
  return {
    id: "scams",
    state: found ? "current" : kind === "error" ? "error" : "missing",
    observedAt: asOf,
    freshUntil: found ? new Date(Date.parse(asOf) + VIEW_TTL_MS).toISOString() : null,
    version: "m4-view-draft-v1",
    scoringEligible: false,
    metrics: {},
    evidence,
    limitations: [explanations[kind]],
  };
}

/** Assemble the draft M6 envelope. No score is calculated: the policy is not approved. */
export function assembleSummary(input: {
  userId: string;
  emailConfirmed: boolean;
  scams: ScamLookup;
  now: number;
}): SafetySummary {
  const asOf = new Date(input.now).toISOString();
  return {
    version: 1,
    generatedAt: asOf,
    policy: { status: "pending", version: null },
    aggregate: { value: null, band: null },
    sources: [
      {
        id: "account",
        state: "current",
        observedAt: asOf,
        freshUntil: new Date(input.now + VIEW_TTL_MS).toISOString(),
        version: "m2-view-draft-v1",
        scoringEligible: false,
        metrics: { emailConfirmed: input.emailConfirmed },
        limitations: ["Email confirmation only. This is not a full account security check."],
      },
      {
        id: "passwords",
        state: "missing",
        observedAt: null,
        freshUntil: null,
        version: "m3-view-draft-v1",
        scoringEligible: false,
        metrics: {},
        limitations: ["Password health is not connected. No vault data is read."],
      },
      scamSource(input.userId, input.scams, asOf),
    ],
  };
}
