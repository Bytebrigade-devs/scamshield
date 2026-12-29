# Module integration notes

These are implemented **draft** frontend contracts. They require review by the owning modules; no team acceptance is implied.

## Module 2 signup

Default target: `/signup`, M2's real signup route in the shared application. The legacy `/signup-preview/` route redirects to `/signup`. `NEXT_PUBLIC_SIGNUP_PATH` may still override the target with another same-origin route; external URLs, protocol-relative URLs and query parameters are rejected.

Immediately before navigating, M1 validates completion and writes `scamshield.m1.handoff.v1` to localStorage:

```json
{
  "version": 1,
  "source": "module-01",
  "onboardingCompleted": true,
  "interest": "messages",
  "referral": "demo7",
  "createdAt": 1792972800000,
  "expiresAt": 1792974600000
}
```

Allowed interest values: `messages`, `passwords`, `both`. Referral is null or 3–32 ASCII letters, numbers, underscores or hyphens. The full answers and familiarity level are excluded. No preferences appear in URLs. This transport requires the same browser and origin. It is not a cross-origin or cross-device solution.

M2 must parse defensively, check all fields, enum values, creation time and expiry (30 minutes), reject stale/malformed records, and remove context after consumption. Client storage is untrusted and must not grant identity, authorization, subscriptions or a safety score. A production server exchange and schema review remain team work. A localStorage write failure keeps the visitor on benefits and explains how to retry.

## Module 5 events

Disabled by default. After review, set `NEXT_PUBLIC_ANALYTICS_ENABLED=true` and rebuild. Subscribe to the DOM event `scamshield:m1:event` in an M5 client adapter, for example:

```ts
window.addEventListener('scamshield:m1:event', (event) => {
  const detail = (event as CustomEvent).detail;
  // Validate the allowlisted schema, consent and destination before forwarding.
});
```

The shape is `{ version: 1, name, timestamp, context }`. Event names: `landing_view`, `cta_click`, `onboarding_started`, `onboarding_step_completed`, `onboarding_completed`, `signup_handoff_clicked`, `referral_link_copied`, `referral_visit`, `experiment_exposure`.

Context only allows step 1–3, variant A/B, CTA placement header/hero/footer and a boolean referral indicator. It never includes answer values, referral codes, raw URLs, passwords or messages. When analytics are enabled, the adapter also posts each event to the M1 endpoint without queueing or retrying. A failed listener must not control onboarding. M5 must agree consent, deduplication, eligible visitors, retention and transport; navigation events can repeat on revisit.

## Backend (draft, 29 December 2026)

Apply `supabase/drafts/M1-migration-0001-draft.sql`, then `M1-migration-0002-draft.sql`, after schema-steward review. Neither is confirmed applied to a shared database.

- `POST /api/m1/events`: allowlisted anonymous events, 1 KB body limit, 600 per minute across all visitors. Stored only when `NEXT_PUBLIC_ANALYTICS_ENABLED=true` and the service-role key is set.
- `GET/POST /api/m1/preferences`: the signed-in user's onboarding interest and referral code. The browser sends a valid handoff whenever it gains a session.
- `GET /api/m1/referral`: the signed-in user's code and signup count. Signed-out share links use a browser-only code and are not attributed.

Open: the handoff lasts 30 minutes and stays in one browser, so later or cross-device email confirmation saves nothing. Any account that signs in with a referral handoff can be attributed once, including older accounts. Event counts are not unique visitors. M5 has not agreed the X-02 contract or retention.

## A/B hook

Disabled by default so the supplied UI copy remains stable. Enable `NEXT_PUBLIC_AB_ENABLED=true` before building. Variant A uses “Find my starting point”; B uses “Discover my starting point” on the landing hero only. Other CTAs are unchanged. Assignment uses cryptographic random bytes and is kept for seven days in the same browser; blocked storage falls back to A. Corrupt/expired assignments are replaced. No conversion uplift is claimed. Suggested evaluation outcome: completed introductions / hero CTA clicks per variant; M5 must approve attribution and analysis before use.

## Persistence and referrals

Progress: `scamshield.m1.progress.v1`, with schema version, enum answers, step, completed state, update and expiry timestamps. Expiry is seven days after the last saved change, checked on app load. Incompatible/corrupt data needs an explicit restart. Blocked writes retain state in memory and show retry; there is no claim that refresh recovery succeeds when saving failed.

Incoming `?ref=demo7` is syntactically validated and stored for seven days. It does not verify a server-owned campaign or count referrals on a server. Outgoing codes are random local demo identifiers. Share links contain only `ref`, never questionnaire answers. Set `NEXT_PUBLIC_SITE_URL=https://your-host.example` for a deployed origin. Localhost links cannot invite people on other devices. Clipboard and Web Share depend on browser support and secure-context rules; manual copy remains available.

The privacy page clears all five Module 01 storage keys. Re-entering an incoming referral URL can attribute that code again. No database migration or Supabase credential is needed for this frontend.

## Shared application integration

Routes live in `src/app/(marketing)/`; the group does not add a URL prefix. The group layout mounts JourneyProvider only for M1, consumes the root font and tokens, and imports styles scoped to `.m1-app`. The root app owns the single Tailwind import. No second app, package manifest, lockfile, Next config, font copy or offline router remains.

`/` is the landing page; `/vault` remains M3's entry. The signup handoff uses M2's `/signup` route; the old `/signup-preview` URL redirects there so existing links do not land on a stale preview. No event delivery or backend score work is included. The root dynamic-app build is retained; static export, trailingSlash and worker overrides were removed with the standalone app.
