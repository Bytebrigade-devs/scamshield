import test from "node:test";
import assert from "node:assert/strict";
import { assembleSummary, type ScamLookup } from "../src/features/safety-score/assemble.ts";
import { aggregateView, effectiveState, parseSummary } from "../src/features/safety-score/model.ts";
import { fetchSummary } from "../src/features/safety-score/service.ts";

const now = Date.parse("2026-12-29T03:00:00.000Z");
const build = (scams: ScamLookup) =>
  assembleSummary({
    userId: "7f8d3c2a-1111-4222-8333-944455556666",
    emailConfirmed: true,
    scams,
    now,
  });
const found: ScamLookup = {
  kind: "found",
  createdAt: now - 60000,
  analysisStatus: "limited",
  analysisMode: "rules_only",
};

test("every lookup result satisfies the client parser and yields no score", () => {
  const cases: [ScamLookup, string][] = [
    [found, "current"],
    [{ kind: "none" }, "missing"],
    [{ kind: "not-durable" }, "missing"],
    [{ kind: "no-access" }, "missing"],
    [{ kind: "error" }, "error"],
    [{ kind: "found", createdAt: now, analysisStatus: "bogus", analysisMode: "x" }, "error"],
  ];
  for (const [lookup, state] of cases) {
    const summary = parseSummary(JSON.parse(JSON.stringify(build(lookup))));
    assert.equal(effectiveState(summary.sources[2], now), state, lookup.kind);
    assert.ok(summary.sources[2].evidence);
    assert.equal(aggregateView(summary, now).value, null);
  }
});

test("password health is never reported as known", () => {
  const passwords = build(found).sources[1];
  assert.equal(passwords.state, "missing");
  assert.deepEqual(passwords.metrics, {});
});

test("the client sends its access token only when it has one", async () => {
  const original = globalThis.fetch;
  const seen: (string | null)[] = [];
  globalThis.fetch = async (_input, init) => {
    seen.push(new Headers(init?.headers).get("authorization"));
    return Response.json(build(found));
  };
  try {
    await fetchSummary("/api/safety-summary", undefined, "token-123");
    await fetchSummary("/api/safety-summary");
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(seen, ["Bearer token-123", null]);
});
