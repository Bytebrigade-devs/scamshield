# M2 local validation

## Profile read path — 29 November 2026

The `public.profiles` row written at signup and by `POST /api/auth/ensure-profile` now has a reader:
`GET /api/profile` returns the signed-in caller's own row, and `/account/subscription` shows the name above
the subscription card. Nothing else changed — no schema, no entitlement, no billing behaviour.

- **Read through RLS, not the service role.** The client is built by `verifiedUser` from the anon key plus
the caller's own bearer token, so PostgREST evaluates `profiles_own_select` as `authenticated`. A test pins
the anon key and the `Authorization` header so a future refactor cannot quietly reach for the service role.
- **No `user_id` filter in the query.** A where-clause would scope the rows in the application and hide a
broken or missing policy; without one the policy decides, and the returned `user_id` is compared to the
token's user. One matching row is shown, zero rows answers `200 {"profile":null}` (the page says no name is
saved yet), and more than one row (`PGRST116`) or another user's row answers **502** rather than showing a
name it cannot vouch for.
- **Failures stay honest.** No or invalid token → 401, storage error → 502, unconfigured server → 503 before
any lookup, non-GET → 405. A profile failure is reported on its own card and does not take the entitlement
read down with it.

Verification on this branch (`main` = `4e465ea`): new `pnpm test:profile` **11/11**; recovery **48/48**,
subscription **35/35**, M2 OTP **6/6**, vault **6/6**, checker 13 tests (12 pass, 1 pre-existing skip), M4 library
**680/680**; `tsc` 0, `eslint` 0, production build clean with `/api/profile` listed as dynamic (19 routes).

- **Not proven here:** that a browser renders the card, and that two real accounts cannot see each other's
  row. The route's wrong-row and multi-row branches are asserted with fakes; the `profiles_own_select` policy
  is still declared, not observed. The two-account check — own row visible, the other invisible, a foreign
  `user_id` insert refused by `profiles_own_insert` — is the next live action, and it needs two logins.
- **Recorded gap:** the applied `public.profiles` DDL (columns, defaults, the two policies) exists only in the
  project, not in `docs/m2-schema.sql`. It must be written down before the table is recreated anywhere.
- **`/checker` joins the `next` allowlist** (29 Nov 2026): the scam checker sends an anonymous visitor to
  `/login?next=%2Fchecker&from=checker` and returns them afterwards, so `checkoutReturnPath` accepts exactly that path
  in addition to its validated checkout shape. Everything else still resolves to `null`, and `pnpm test:recovery`
  pins the refusals (`/evil`, `//evil.example`, absolute URLs, a fragment, a query).

### Added the same round — rename and real check counts

The page can now do two things it could not do when the read path landed: **rename the account** and **show how many
checks are used and left**.

- **`PATCH /api/profile`** runs with the caller's own token, so `profiles_own_update` is the boundary; names are
  cleaned exactly as ensure-profile cleans them (control/zero-width stripped, whitespace collapsed, capped at 100),
  both-blank is refused **before** any write, and a row that returns for a different user is a 502. It `upsert`s,
  because an account with no row (no name ever supplied) should get one rather than fail with "not found".
- **`GET /api/usage`** reads M4's own counters — `checker_quota_buckets.completedCount` / `reservedCount` — keyed by
  the **verified session's uuid**, with the ceiling from the same entitlement decision `/api/check` uses. The page
  renders "3 of 15 used · 12 left" for today and for the trial or monthly window. Three honest states instead of a
  guess: `available:false` when `M4_DURABLE_STORE` is not selecting the durable store (an in-memory counter is a
  number that means nothing across instances), **0** for a window that has already ended, and **502 with no totals**
  when the count cannot be read.
- **Not built, deliberately:** payment history (`subscription_payments` is a draft whose applied state is unrecorded —
  UI against an unverified table would show an empty or broken box), past checks on the account page (the checker's
  history screen and `/api/history` already own that read), and password change (the recovery flow is the supported
  path today).

Verification for the round: `pnpm test:profile` **18/18** (11 read + 7 rename), new `pnpm test:usage` **15/15**
(9 arithmetic + 6 route), recovery **48/48**, subscription **35/35**, m2 **6/6**, vault **6/6**, checker **13/13**,
M4 library **680/680**, `tsc` 0, `eslint` 0, production build clean with **20 routes** (`/api/usage` dynamic).
`docs/M2-VALIDATION.md` records what remains unproven: the browser render and the two-account RLS observation.

## Resend hardening and full local pass — 28 November 2026

Scope: `POST /api/auth/confirmation-link` no longer trusts its `resend: true` body flag. Supabase's
`generateLink({ type: "signup" })` **creates** an unconfirmed account when the address is unknown —
the password passed to that call then works for sign-in once the account is confirmed. The route
therefore checks the credentials with `signInWithPassword` before generating a link: only
`email_not_confirmed` (existing account, correct password) continues; an unknown address, a wrong
password or an already-confirmed account all receive the same content-free
`200 {"ok":true,"expiresInSeconds":300}` with nothing created, generated or mailed. No public
entitlement, billing or schema behaviour changed.

Live evidence against the configured development project (throwaway accounts, deleted afterwards;
no tokens, links or passwords printed):

- `generateLink({ type: "signup" })` for an unknown address: HTTP 200, `action_link` present,
  user created with `email_confirmed_at = null`; `signInWithPassword` with the supplied password
  answered `email_not_confirmed`. This is the bug the probe closes.
- Existing unconfirmed user: `generateLink({ type: "signup" })` succeeded on the first and on a
  second (resend) call, returning the same user id. Resend itself is valid when the account exists.
- Wrong password on an unconfirmed account: `invalid_credentials`. Correct password:
  `email_not_confirmed`. The two are distinguishable, which is what makes the gate safe.
- `node scripts/check-otp-expiry.cjs --quick`: a freshly issued recovery code verified (HTTP 200,
  session issued).
- The **full** expiry run on 28 November 2026 **failed**: a code issued 320 s earlier still verified,
  while `AUTH_OTP_EXPIRY_SECONDS` says 300, so the script exited 1. The project's email OTP window
  was therefore longer than the app claims (Supabase's default is 3600 s). **Resolved 3 December
  2026:** the project field `mailer_otp_exp` was 3600 s and is now **300 s**; the same full run
  refuses a 320-second-old code with `otp_expired` and exits **0**, so the "5 minutes" copy and the
  countdown are now true. Reading or setting it through the Management API uses `mailer_otp_exp` —
  `mailer_otp_expiry` is GoTrue's variable name and returns nothing from the API. The failed run also
  revealed that the script called `process.exit(1)`, skipping its `finally` cleanup and leaving two
  throwaway accounts behind; it now sets `process.exitCode` and returns so the accounts are always
  deleted, and the two leaked accounts were removed manually afterwards.
- `node scripts/check-resend.cjs`: key accepted, **0 verified domains**. `onboarding@resend.dev`
  can only deliver to the Resend account owner; any other recipient is refused with 403, so live
  auth mail is not production-ready until a sending domain is verified. The signup route reports
  that failure as a 502 and does not fall back to Supabase's mailer (fallback is 503-only).
- The fixed route was exercised end to end against the production build (`next start` on
  `127.0.0.1:3100`, throwaway accounts deleted afterwards): resend for an unknown address →
  `200 {"ok":true,"expiresInSeconds":300}` and **no account created**; resend for an existing
  unconfirmed account with the right password → probe and link generation succeeded, then Resend
  refused the mail (no verified domain) and the route answered 502 with the account left
  unconfirmed; the same address with a wrong password → the same 200 and no mail; a fresh signup
  whose confirmation mail failed → 502 with its account deleted (a later sign-in answered
  `invalid_credentials`).
- Live RLS and two-account isolation (two throwaway confirmed accounts, one service-role
  subscription row each, deleted afterwards): each account's direct `select` returned exactly one
  row and it was its own; direct `insert`, direct `update` of the other account's row and direct
  `delete` were all refused with `42501 permission denied for table subscriptions`; `GET
  /api/subscription` returned Sentinel for A and Guardian for B, each with `canRunCheck: true` and
  matching `user_id`; no token → 401 `Log in to manage your subscription.` The configured database
  therefore has the M2 schema, the select-only policy and the revoked browser grants in place.
- Live subscription write path, pre-merge (one throwaway confirmed account, deleted afterwards): no
  subscription initially (`canRunCheck: false`); `PUT` allocated the Sentinel trial with
  `billing_cycle: null` and exactly 7 days between `started_at` and `renews_at`; a second `PUT`
  answered 409; `POST` replaced the trial with Guardian monthly, active, `mocked: true`; `GET`
  then reported `canRunCheck: true`, 200 monthly and 15 daily checks; a declined mock payment
  answered 402 and changed nothing; `DELETE` set `cancelled` while keeping the plan, the same
  `renews_at` and `canRunCheck: true`; a plan change while that entitlement was valid answered 409;
  an unknown plan answered 400. `emailSent` was `false` because `TRIAL_EMAIL_FROM` is not set, so
  the trial-start email was not attempted.

Test suite: `pnpm test:recovery` reports **40 passed, 0 failed** — the previous 39 plus the signup-name case below. The earlier 35 were the previous round plus three
regression cases (resend for an unknown address, resend with a wrong password, resend without an
anon key) and the unknown-address case rewritten around the real `generateLink` behaviour. The
file's test structure was also repaired: the expiry-window and Reply-To groups had been inserted
inside two unrelated signup tests, so they only ran as nested subtests and their parent assertions
sat in the wrong scope. They are now independent tests.

Other local results on the merged tree (`origin/main` at 5c8b5d8): `pnpm test:subscription` **35**
passed (the 34 from main plus the PGRST204 case below); `pnpm test:m2` 6 passed; `pnpm test:vault` 6
passed; `pnpm test:checker` 13/13 once a production build exists (its CSS guard skips with "no
production build found" otherwise); `pnpm typecheck` and ESLint clean; `pnpm build` passed on
Next.js 16.4.6 with **18 routes** (both auth routes and `/api/history` dynamic).

### Merged main — billing retry fixed — 28 November 2026

Merging `origin/main` brought the M2 billing ledger and the M4 checker (137 files). The merged tree
passed the suites, but the first live purchase answered **409**. With
`docs/m2-billing-schema-draft.sql` unapplied, PostgREST reports a missing column as **PGRST204**
("Could not find the 'auto_renew' column of 'subscriptions' in the schema cache"), not SQLSTATE
`42703`; `isMissingBillingSchema` only recognised 42703/42P01, so the access-only retry never ran.
It now treats a PGRST204 that names one of the four billing columns as the missing-migration case;
a PGRST204 naming any other column still fails 409. A regression test pins both.

Re-run on the rebuilt production app: `POST /api/subscription` → **200**, Guardian active,
`priceLkr: 990`, `billingRecorded: false`, `paymentRecorded: false` (the ledger table is also
unapplied), `GET` → 200 monthly / 15 daily checks, `DELETE` → cancelled with the same `renews_at`.

Not run: an actually delivered auth email, which needs a verified sending domain, and a browser
walkthrough of the backend-mode screens, because signup cannot complete while that domain is
missing. The full OTP expiry wait was run and **failed** on 28 November 2026 (the window was longer
than the declared 300 s) — **closed 3 December 2026**, when the project field `mailer_otp_exp` was set
to 300 and the same wait passed.

### PR #81 review round — 28 November 2026

Review: **CHANGES REQUESTED**, 2 blocking + 4 should-fix. Fixed in this round unless noted.

- **B1 — the recovery contract is now measured, not assumed.** For a random address,
  `generateLink({ type: "recovery" })` answered **404 `user_not_found`** ("User with this email not
  found") and a following `listUsers` showed **no new row**. Unlike the signup variant, recovery
  does not create an account, so "unknown address = sent, nothing created" holds against the live
  project. No code gate was needed; this bullet is the evidence the review asked for.
- **B2 — signup no longer dead-ends on a 502.** The client fallback to Supabase's mailer now runs on
  **502 as well as 503**, for signup, resend and password recovery. A configured-but-unverified
  Resend sender therefore falls back to the project's mailer (subject to its SMTP setup and rate
  limits) instead of looping on "could not be sent". A fresh signup still deletes its account
  before Supabase's `signUp` recreates it, so no unusable row is left.
- **S1 — recovery admin failures are honest.** `generateLink` is treated as "no such address" only
  for a **404**. Any other status, a missing status or a thrown call now returns 502
  (`unavailable`), not the old fake `sent`. New test: 500 and an unknown-shape failure both answer
  502 and send nothing; `pnpm test:recovery` is now **39/39**.
- **S3 — the enumeration claim is narrowed** to the resend path in the route header; the signup
  path still returns 409, exactly as the code does.
- **S4 — limiter scope documented** in both route headers and `docs/M2-BACKEND.md`: the budget is
  per warm instance (N instances → N × budget) and the caller key reads the left-most
  `x-forwarded-for` entry, so it is a backstop, not a control; the per-address budget is the real
  anti-abuse bound.
- **Notes:** `.env.example` now comments out `AUTH_MAIL_DRIVER`/`AUTH_MAIL_OUTBOX` so the safe
  default is explicit; the no-same-origin-check rationale is in both route headers (a JSON body
  forces a CORS preflight the server never grants); the three files missing a trailing newline now
  have one.
- **S2 is closed — 3 December 2026.** The live `verify:otp-expiry` run now **passes**: a code issued
  320 s earlier is refused with `otp_expired` and the script exits 0. The fix was the Supabase project
  setting, `mailer_otp_exp` = 300 seconds (it read 3600); `AUTH_OTP_EXPIRY_SECONDS` on the app side was
  already 300. Read back through the Management API after the change and proven by the probe, not by the
  dashboard alone. Because GoTrue has one window for every email token, confirmation and invite links
  are 300 s too — a signup mail opened six minutes late now fails and needs a resend. Raising both sides
  to 900 s is the alternative and would be a code plus copy change.

## Signup name fields — 28 November 2026

The team signup now matches the private M2 app: first name and last name are required, stored on the
account, and reported at field level (the empty field carries the error). `POST
/api/auth/confirmation-link` accepts optional `firstName` / `lastName`, strips control characters
(which could become header/markup injection in a future email or PDF) and zero-width characters,
collapses whitespace, rejects either name over 100 characters with 400, and stores **only the keys
actually supplied** in `user_metadata` as `first_name` / `last_name`. The client-side `signUp`
fallback carries the same values in `options.data`. Existing clients that omit the names still
work.

`user_metadata` is writable by the account holder (`auth.updateUser({ data })`), so the name is a
display value, **not verified identity**. Nothing in `src` reads it yet; it is stored for parity, and
when M1 adds `/privacy` it must list the name as collected personal data. Browser coverage of the
two fields is not in the Playwright suite (the auth screens are not there); the route test and the
build are the current evidence.

- `pnpm test:recovery`: **40 passed** (the existing signup-name case now also covers control/zero-width
  cleaning and partial-key storage); `pnpm typecheck` and the production build pass. Branch
  `feat/m2-signup-names`.
- This closes the visible difference between the team signup (`scamshield-liart-five`) and the
  private signup (`scamshield-m2-private`).

**Profile row — 29 November 2026.** The name is also written to `public.profiles` (applied 28 November 2026), which
is what the dashboard, the profile screen and future emails read; reading `user_metadata` server-side needs a
privileged admin call. The route upserts `{ user_id, first_name, last_name }` right after `createUser` with the
service role, and the client-side `signUp` fallback upserts its own row under the table's `profiles_own_insert`
policy (`user_id = auth.uid()`). **A failed row never fails the signup** — it is logged, the confirmation mail still
goes out, and the `user_metadata` copy remains the backfill source. `scripts/test-recovery.cjs` asserts the row, the
cleaned values, the nameless case (no row) and the swallowed failure.

## Duplicate-email detection at signup — 28 November 2026

An address that already has an account now produces one notice on both signup paths, with links to log in and to
reset the password, instead of a bare sentence on one path and a **false success** on the other.

- **Route:** `createUser` failures are matched on GoTrue's `email_exists` code first, message regex second, and answer
  **409** with `EXISTING_ACCOUNT_MESSAGE` (which names both account states, because "log in" is wrong for an account
  that was never confirmed). Verified by test to create no account, send no mail, generate no link and write no
  profile row.
- **Client fallback:** Supabase answers a duplicate `signUp` with an obfuscated success — a user object whose
  `identities` array is empty. `src/lib/auth-signup.ts::isExistingAccountSignUp` reads that, the screen shows the
  notice with **Log in** / **Forgot password?** links, skips the "check your email" state, and **skips the profile
  upsert** (that row belongs to the account's real owner, not to whoever typed the address). Unrecognised shapes
  return `false`, so a Supabase change cannot block a genuine signup.
- `pnpm test:recovery`: **41 passed** (40 + the duplicate notice, with the helper cases inside it); `pnpm typecheck` and
  ESLint clean. Branch `feat/m2-existing-email-notice`.
- **Not covered:** the auth screens are not in the Playwright suite, so the rendered notice and its links are asserted
  by the helper and the route test, not by a browser.

## Ensure-profile on first login — 28 November 2026

`public.profiles` was empty on the live project while one account (`svishwa0800@outlook.com`, 22:01:17 UTC) carried
its names in metadata. The Vercel log explains it: `[auth-mail] Resend rejected … HTTP 403 - You can only send
testing emails to your own email address (lahiruachintha23@gmail.com)` with a **502** on the route. Resend's test
sender refuses every recipient except the account owner, so the route deleted its account, the page fell back to
Supabase `signUp`, and that path cannot write the row — confirmation is required, so there is no session and
`profiles_own_insert` refuses the browser insert.

`POST /api/auth/ensure-profile` now runs after a successful login and creates the row when it is missing:

- **Subject** comes from the verified token, never the body — one caller cannot touch another account.
- **Name** comes from that account's `user_metadata`, cleaned (control/zero-width stripped, whitespace collapsed, capped
  at 100) — so this route cannot write an arbitrary name.
- **Never overwrites**: `ON CONFLICT DO NOTHING`, so an existing or edited row survives every login.
- No name ⇒ **no row** and a `200 {ok:true, profile:null}` — an all-empty row would be noise, not data.
- Missing/invalid token ⇒ **401**; storage failure ⇒ **502**; unconfigured server ⇒ **503** before any lookup.

- `pnpm test:recovery`: **48 passed** (41 + 7 ensure-profile cases: create, cleaning, no token, invalid token, no
  names, storage failure, unconfigured server). `pnpm typecheck` and ESLint clean. Branch `feat/m2-ensure-profile`.
- **Not covered:** the login screen's call is not browser-tested (the auth screens are not in the Playwright suite);
  the next real login on production is the observation that closes it.

## Confirmation link for signup, emailed code for password reset — 21 November 2026

Scope: registration verification uses Supabase's emailed confirmation link (`signUp` with `emailRedirectTo`, plus a resend action for unconfirmed accounts). Password reset uses an emailed code that M2 issues itself: `POST /api/auth/recovery-code` calls the service-role admin API (`generateLink({ type: "recovery" })` → `email_otp`) and delivers it through Resend, then the browser exchanges it with `verifyOtp({ type: "recovery" })` and `/reset-password` sets the new password. This removes the reset flow's dependency on the Supabase project's SMTP settings. The code length is a Supabase project setting, not a constant — **this project issues 8 digits**, so nothing in the app may pin 6. No schema, entitlement or billing behaviour changed.

- Live verification against the real project (21 November 2026, throwaway user, deleted afterwards): `createUser` 200 → `generateLink({type:"recovery"})` returned `data.properties.email_otp` = an **8-digit** code with `verification_type: "recovery"` → `verifyOtp({email, token, type:"recovery"})` **issued a session** for that user → `deleteUser` 200. So code generation and the browser-side exchange are proven end to end; only mail delivery remains unproven.
- `node scripts/test-recovery.cjs`: **17 passed, 0 failed** — code never returned to the browser, unknown address indistinguishable from known and sends nothing, missing sender reported rather than faked, failed delivery reported as a failure, malformed address refused before any admin call, `GET` refused, rate limit on the fourth request, an 8-digit code emailed intact, the flat REST shape accepted as well as the SDK's `properties` shape, a malformed code answered with 502 rather than a silent success, the development outbox delivering with no mail provider, a **production build refusing the outbox driver and writing nothing**, and Resend taking precedence when both are configured. Runs as `pnpm test:recovery` and as a CI step.
- **Full flow verified live** on 21 November 2026 with a throwaway account (created, exercised, deleted; every step HTTP 200): `POST /api/auth/recovery-code` → `{"ok":true,"devChannel":"outbox"}` → an 8-digit code appeared in `.dev-outbox` → `verifyOtp({ type: "recovery" })` issued a session for that user → a new password was set with that session → login with the new password succeeded. Nothing was emailed; the development outbox carried the code. This proves every step except Resend delivery, which still needs `RESEND_API_KEY` and a verified sender.
- `node --experimental-strip-types --test tests/otp.test.ts`: **5 passed** (`pnpm test:m2`).
- `node scripts/test-subscription.cjs`: **28 passed** on this branch (the three billing-ledger cases live on `feat/m2-billing-ledger`).
- `tsc --noEmit`: passed. ESLint on every touched file: clean. `next build --webpack`: see below.
- Live check against the dev server on 127.0.0.1:3000: `POST /api/auth/recovery-code` returned **503** `{"error":"Email delivery is not configured on this server. Set RESEND_API_KEY and AUTH_EMAIL_FROM, then restart the server."}` — the honest failure this change exists to produce. Before it, the same situation returned a success message with no email sent.
- Not run: an actually delivered code. That needs `RESEND_API_KEY` and `AUTH_EMAIL_FROM` (or `TRIAL_EMAIL_FROM`) set on a Resend-verified sender, and the signup link additionally needs Supabase SMTP plus `{{ .ConfirmationURL }}` in the **Confirm sign up** template. Demo mode exercises the reset screen with the fixed code `000000` and sends nothing.

Honest limits: a 200 from `signUp` or from the recovery route means "accepted", and only the recovery route can now distinguish "not configured" (503) and "send failed" (502) from "sent". The rate limiter is in memory per process, so a restart clears it — stated in `src/lib/recovery-code.ts` rather than implied to be durable.

## Retry idempotency tests — 25 November 2026

Test-only round on the checkout/trial retry contract (PR #69, branch `test/m2-subscription-retry-idempotency`, authored by the M4 owner and merged under `GITHUB-GUIDE.md` §6 house rule 2). **No production code changed** — the route, SQL and schema are untouched.

- `node --test scripts/test-subscription.cjs`: **34 passed, 0 failed** (was 32). Two new cases: a **retried checkout after a lost response** returns **409** `"An entitlement is already valid…"` with exactly one `subscription_payments` insert and one `subscriptions` write; a **retried trial start** returns **409** `"Your one-time trial has already been allocated…"`, never inserts a second row and never writes a charge.
- Both retries re-read the row the first request committed; the harness gained a `statefulRead` option for this (a fixed fixture cannot model a retry). Its default behaviour is unchanged.
- Red-to-green checked by short-circuiting each guard in turn — `route.ts:86` and `:69` — which made the retry return **200** and the new tests fail; each mutation was reverted with `git checkout --`.
- `tsc --noEmit` and `eslint .`: exit 0. CI: `app-ci.yml` ubuntu + windows both **success** on the PR head.
- **Not run:** any live Supabase write. The harness is a double, not PostgREST, so this proves the route's decision order, not database behaviour.
- The 28-test (20 Nov) and 32-test (22 Nov) counts in the sections below are dated snapshots of their rounds and are not rewritten.

## PR #50 follow-up review — 22 November 2026

Fixes for the second review on `feat/m2-billing-ledger`: the missing-column fallback was only exercised on the insert branch, and the PR description contradicted the code. Commands run from the repository root on local Node v24.19.0; CI pins 24.22.1.

- `node scripts/test-subscription.cjs`: **32 passed, 0 failed** (was 31). New case: an existing, expired subscription (`current` set) checks out while the billing columns are missing (`42703`) — 200, `billingRecorded: false`, exactly two `update` writes on `subscriptions` and never an insert, the retry still carrying `plan` and `billing_cycle` while `price_lkr`, `currency`, `payment_method` and `auto_renew` are absent.
- `tsc --noEmit`: passed, no diagnostics. ESLint on `scripts/test-subscription.cjs`: clean.
- CI evidence for the head this review names, `b53224f`: `app-ci.yml` ran `Node 24 / ubuntu-latest` and `Node 24 / windows-latest`, both **success** (workflow run 44928061366, jobs 136918424615 and 136918424419). This commit is covered by the same workflow and its path filter.
- The PR description now states the degradation path (`billingRecorded: false`, access unaffected, `paymentRecorded` reported separately), says the draft may be applied before or after this code, and drops the claim that the write fails on unknown columns.

Not run: any live Supabase write. `docs/m2-billing-schema-draft.sql` is still unapplied, so the degradation path is exercised by the harness only, not against a database.

## PR #50 review round — 21 November 2026

Fixes for the review on `feat/m2-billing-ledger` (items 1–4 plus the minors). Commands run from the repository root on local Node v24.19.0; CI pins 24.22.1.

- `node scripts/test-subscription.cjs`: **31 passed, 0 failed** (was 28). New cases: a ledger failure still returns 200 with `paymentRecorded: false` and the subscription row intact and no card-data keys; checkout returns 200 with `billingRecorded: false` when the billing columns are missing (Postgres `42703`); a genuine write failure still returns 409, is not retried and records no charge.
- `tsc --noEmit`: passed, no diagnostics. ESLint on `src/app/api/subscription/route.ts` and `scripts/test-subscription.cjs`: clean.
- `next build --webpack`: compiled successfully, TypeScript check passed, 15 routes, empty stderr.
- CI: `app-ci.yml` ran `Node 24 / ubuntu-latest` and `Node 24 / windows-latest` on both `5f974bc` and `b53224f`, all four **success**. That workflow's path filter includes `src/**`, `scripts/**` and `package.json`, so this PR is covered by CI; only `m4-tests.yml` is scoped to `src/lib/scam-checker/**`.

Not run: any live Supabase write. `docs/m2-billing-schema-draft.sql` is still unapplied, so the degradation path is exercised by the harness only, not against a database.

## Current head validation — 20 November 2026

- `pnpm test:subscription`: 28 passed, zero failed.
- `pnpm typecheck`: passed; `pnpm lint`: clean.
- `pnpm build` on Next.js 16.4.6: passed; 14 routes, including the M2 screens and `/api/subscription`.
- Shared app CI (`.github/workflows/app-ci.yml`) runs install, lint, typecheck, the subscription suite, build and the vault test on ubuntu and windows.
- The sections below are historical evidence for earlier baselines, not this head.

## Current frontend demo validation — 26 October 2026

- All 23 automated policy, retained API and frontend dummy-state tests passed.
- TypeScript checks and the production build passed; all 11 pages generated successfully.
- The browser flow passed: signup, trial, keep/cancel, reset demo, saved dummy card, DEMO10 discount, declined and successful checkout, state after refresh, card removal, plan changes, expired scenario, logout/login and password-reset simulation.
- The complete browser flow made zero backend or payment requests. Full card numbers, security codes and passwords were absent from persisted demo data.
- Desktop and 375px mobile layouts were inspected. Mobile had no horizontal overflow. The production build's expired badge and plan action were checked after the final adjustment.
- This validates the frontend presentation only. No real account, payment, email, database or M4 integration is claimed. See `FRONTEND-DEMO.md` for the current flow.

## Earlier backend milestone

Date: 18 October 2026.

- Policy/API test runner: **16 passed**, zero failed. Covers access expiry, cancellation, trials, plan quotas, blocked states, malformed requests, mocked decline, forged identity/expiry, calendar billing and unauthenticated requests. API tests stub Supabase; they do not test the live database.
- TypeScript: passed with `tsc --noEmit --incremental false`.
- Production build: passed with Next.js 14.2.35; 11 generated pages including password recovery routes and dynamic subscription API.
- Rendered production UI: inspected pricing at narrow and wider panel widths, billing selection, checkout and missing-configuration error. Found and fixed Tailwind omission of dynamically assembled button/alert variant classes. Rebuilt successfully after the fix.
- Screenshot: `docs/evidence/pricing.png`, actual locally rendered pricing screen. It shows implementation, not a Figma design or a live payment.
- Not run: real Supabase registration/login, reset-email delivery, SQL execution, live RLS permissions, two-user isolation and M4 integration. These require the agreed development database and configuration.

No application changes were pushed, no PR was published, no shared database was changed, and no original project source files were replaced. This working copy contains the user's pre-existing UI edits as well as the interim implementation.
