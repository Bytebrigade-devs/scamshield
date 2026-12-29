import test from "node:test";
import assert from "node:assert/strict";
import {
  generateServerReferralCode,
  parseM1Event,
  parseM1Handoff,
} from "../src/lib/m1-backend.ts";
import { safeReferral } from "../src/features/landing/model.ts";
import { isSameOriginRequest, readCookieValue } from "../src/lib/session-request.ts";

test("parseM1Handoff validates schema, enums, referral format, and 30-minute window", () => {
  const now = 1_800_000_000_000;
  const valid = {
    version: 1,
    source: "module-01",
    onboardingCompleted: true,
    interest: "messages",
    referral: "demo_7-ok",
    createdAt: now - 5_000,
    expiresAt: now + 25 * 60 * 1000,
  };
  assert.deepEqual(parseM1Handoff(valid, now), valid);

  assert.equal(parseM1Handoff({ ...valid, expiresAt: now - 1 }, now), null);
  assert.equal(parseM1Handoff({ ...valid, createdAt: now + 120_000 }, now), null);
  assert.equal(parseM1Handoff({ ...valid, interest: "admin" }, now), null);
  assert.equal(parseM1Handoff({ ...valid, referral: "https://evil.test" }, now), null);
  assert.equal(parseM1Handoff({ ...valid, extra: "leak" }, now), null);
  assert.equal(parseM1Handoff({ ...valid, onboardingCompleted: false }, now), null);
});

test("parseM1Event enforces allowlist and rejects PII or unknown context keys", () => {
  const ok = parseM1Event({
    version: 1,
    name: "onboarding_step_completed",
    timestamp: "2026-12-24T00:00:00Z",
    context: { step: 2, variant: "B", placement: "hero", referral: true },
  });
  assert.deepEqual(ok, {
    version: 1,
    name: "onboarding_step_completed",
    step: 2,
    variant: "B",
    placement: "hero",
    hasReferral: true,
  });

  assert.equal(parseM1Event({ version: 1, name: "unknown_event" }), null);
  assert.equal(parseM1Event({ version: 1, name: "cta_click", context: { step: 4 } }), null);
  assert.equal(
    parseM1Event({
      version: 1,
      name: "cta_click",
      context: { referralCode: "secret123" },
    }),
    null,
  );
  assert.equal(
    parseM1Event({ version: 1, name: "landing_view", userId: "should-not-exist" }),
    null,
  );
});

test("generateServerReferralCode produces valid URL-safe referral codes", () => {
  for (let i = 0; i < 10; i++) {
    const code = generateServerReferralCode();
    assert.equal(safeReferral(code), code);
  }
});

test("session-auth helpers parse cookies and check same-origin headers safely", () => {
  assert.equal(
    readCookieValue("foo=bar; scamshield_access_token=jwt%2Etoken; x=1", "scamshield_access_token"),
    "jwt.token",
  );
  assert.equal(readCookieValue("foo=bar", "scamshield_access_token"), null);

  const sameOriginReq = new Request("https://scamshield.example/api/m1/events", {
    headers: { "sec-fetch-site": "same-origin" },
  });
  const crossOriginReq = new Request("https://scamshield.example/api/m1/events", {
    headers: { "sec-fetch-site": "cross-site" },
  });
  assert.equal(isSameOriginRequest(sameOriginReq), true);
  assert.equal(isSameOriginRequest(crossOriginReq), false);
});
