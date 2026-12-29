import test from "node:test";
import assert from "node:assert/strict";
import { assembleSummary, type ScamLookup } from "../src/features/safety-score/assemble.ts";
import { aggregateView, parseSummary } from "../src/features/safety-score/model.ts";
import { applyScore, scoreSummary } from "../src/features/safety-score/scoring.ts";

const now = Date.parse("2026-12-29T03:00:00.000Z");
const day = 86400000;
const check = (ageDays: number, analysisStatus = "completed"): ScamLookup => ({
  kind: "found",
  createdAt: now - ageDays * day,
  analysisStatus,
  analysisMode: analysisStatus === "unavailable" ? "none" : "rules_and_ai",
});
const build = (scams: ScamLookup, emailConfirmed = true) =>
  assembleSummary({ userId: "7f8d3c2a-1111-4222-8333-944455556666", emailConfirmed, scams, now });

test("points follow the draft policy and missing data counts as zero", () => {
  assert.deepEqual(scoreSummary(build(check(1)), now), { value: 60, complete: false });
  assert.deepEqual(scoreSummary(build(check(30)), now), { value: 60, complete: false });
  assert.equal(scoreSummary(build(check(31)), now)?.value, 30);
  assert.equal(scoreSummary(build(check(1, "unavailable")), now)?.value, 30);
  assert.equal(scoreSummary(build({ kind: "none" }), now)?.value, 30);
  assert.equal(scoreSummary(build({ kind: "none" }, false), now)?.value, 0);
});

test("a failed read produces no score", () => {
  const summary = build({ kind: "error" });
  assert.equal(scoreSummary(summary, now), null);
  assert.equal(applyScore(summary, now).aggregate.value, null);
});

test("the screen accepts an incomplete draft score without a band", () => {
  const scored = parseSummary(JSON.parse(JSON.stringify(applyScore(build(check(1)), now))));
  const view = aggregateView(scored, now);
  assert.equal(view.value, 60);
  assert.equal(view.band, null);
  assert.match(view.reason, /Incomplete/);
  // Stale evidence still suppresses it.
  assert.equal(aggregateView(scored, now + day).value, null);
});
