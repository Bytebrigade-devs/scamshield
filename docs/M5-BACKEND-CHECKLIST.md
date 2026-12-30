# Module 5 backend checklist

The primary requirement numbering follows Interim Report §4.8, Tables 33–39. The Module Contributions and Connections guide §8 and Team Modules and Interim Deadline Guide pp. 5–6 describe ownership and staged delivery. The IS 2901 proposal adds context for real-time analytics, anomaly detection and journeys. The repository's M5 SRS uses a different FR-M5-13 for the shared M6 score view. Both requirements are tracked below.

| Task | Backend acceptance checklist | Repository baseline and status |
| --- | --- | --- |
| M5-01 | Verify session and server-owned role on every admin API. Deny anonymous and ordinary accounts. Record appropriate access denials without secrets. | Locally tested: middleware, layout and staff API checks. Support attempts to use the admin-only exports are recorded. General denial logging remains pending. |
| M5-02 | Count signups and plan/status breakdowns; search names and email; combine filters; paginate; return only approved fields. | Locally tested: directory search, combined filters, pagination and account details are wired in backend mode. The overview counts account records created within the selected rolling window. Signup chart and recorded subscription-status breakdown reconcile to the selected period in local tests. |
| M5-03 | Calculate mock monthly recurring revenue from current paid active counts by tier at LKR 490/990/1,990 per month; document cycle normalization and reconcile fixtures. | Overview API returns active subscribers by tier and mock MRR at monthly list prices. This metric uses the same monthly list price across billing cycles. It does not represent actual receipts or apply quarterly/yearly discounts. Two existing cards can opt into backend data. Supabase verification pending. |
| M5-04 | Aggregate active users, vault counts, and checker volume by time, X-13 category/outcome and approved confidence bands. Label missing inputs and avoid claiming categories are confirmed incidents. | Synthetic views. Retained M4 category and outcome aggregates are implemented locally. Vault counts and alert rules remain blocked. |
| M5-05 | Date-filter funnel and subscription conversion, trials and churn. Define steps, denominators, deduplication and time windows. | The rolling account signup count is wired locally. Funnel, conversion, trial and churn need X-02 producer integration and metric definitions. |
| M5-06 | Cohort retention and churn over observation windows; show periods that have yet to occur as unavailable. | Synthetic views. Resolve conflicting cohort and active definitions before implementing. |
| M5-07 | Server-authorized CSV for signups/revenue and the repository SRS's directory and audit datasets; allowlisted fields, RFC 4180 quoting, formula protection, audit entry before download. | CSV formatting and tests exist. Directory and audit CSV are locally tested and wired in backend mode. Both use formula protection and audit-on-export. The combined overview CSV covers signup totals, chart buckets, recorded statuses and current estimated monthly revenue. Funnel/referral exports await their data contracts. |
| M5-08 | Referral/campaign visits, signups and conversions with an agreed attribution window and privacy-safe identifiers. | Synthetic analytics. Attribution contract pending. |
| M5-09 | Inspect approved account metadata. Suspend/reactivate with a reason, real access enforcement, vault preservation and attributable audit. | Directory and administrator-only subscription moderation are wired. Local tests cover role denial and valid-only restore. The approved permissions reserve suspension and reactivation for administrators. Suspension blocks checker access. Login and history remain available (FR04). |
| M5-10 | Staff access, role-specific permissions, view-only support revenue, admin-only suspension and pricing/role changes. Test each privileged route and denied action. | Existing RBAC allows admin/support access and revenue reads. The approved permission matrix allows revenue reads for Support and Administrators and reserves subscription suspension and reactivation for Administrators (M5-OD-01). Security Analyst remains proposed. |
| M5-11 | Append-only audit for sensitive actions, exports and denied privilege attempts; verified actor, role, action, target, reason and time; staff filters/pagination; atomic writes where possible. | The demo audit display is preserved. Audit migration, staff query API and audited export implemented and tested in local PostgreSQL. Directory export, ticket resolution and verified support export denials now write to audit. Moderation and staff replies also write audit records. The schema steward verified the applied audit SQL on shared-dev as of 11 December 2026 (FR05). General denial policies remain pending. |
| M5-12 | Ticket intake, staff inbox, assignment/priority/status, replies and resolution; authorized private notes; review privacy-safe verdict feedback and audit changes. | Synthetic inbox and applied support SQL. Staff list and audited resolution tested locally. APIs exclude private notes. The inbox lists, replies and resolves. The separate customer support page creates and reads own tickets and replies. M1 wording, M2 navigation, assignment and retention review remain pending. |
| M5-13 | Measure typical reads, searches and exports with several thousand synthetic rows. | Partial: Local PostgreSQL measured signup aggregation, deep directory/audit pages and filtered ticket pages with generated data. Production-like load and cross-module metrics still need testing. |
| M5-14 | Combined monitoring with source, freshness, health, latency, rate-limit pressure and incident state. Provide auditable alerts and authorized diagnostic links once rules are agreed. | Partial: overview uses the M5 operations endpoint for current open tickets and Sri Lanka-day audit totals. Retained checker counts and simulated payments are available where their DB tables exist. Alert workflow still needs approval. |
| M5-15 | Reproducible synthetic seed generator with reset, sufficient rows and environment instructions; confirm shared ownership. | Static fixtures and demo guide exist. The local fixture generates 3,000 accounts/profiles, 2,400 subscriptions, 900 tickets and 3,200 audit rows. Reset by rerunning the disposable database test. Unapproved cross-module events remain outside the fixture. |
| M5-16 | Preserve the existing admin designs; map screens to backend states and metrics. | Screens and design assets exist. Backend mode is the default: overview, directory, audit, support inbox, monitoring and scam intelligence read the shared backend, and unsupported views show labelled `Unavailable` states instead of synthetic figures. `NEXT_PUBLIC_M5_MODE=demo` restores the synthetic preview. |
| M5-17 | Keep activity, sequence and data-boundary diagrams aligned with actual auth, operations, analytics and integration paths. | Draft UML exists. Update as implementation changes. |
| M5-18 | Proposed anomaly detection with approved baseline, tolerance and minimum sample; severity, reason, next step, acknowledgment and false-positive handling. | Synthetic/draft. Await team approval of thresholds. |
| M5-19 | Proposed privacy-safe user-journey reconstruction based on consented, allowlisted events and agreed retention. | Pending. Requires event contract and explicit privacy/identity-join decision. |
| M5-20 | Document a refresh/freshness strategy and support empty, partial, stale and failure states. | Overview, directory, audit and operations reads are uncached. Directory/audit show loading, empty, error and access-denied states. Cross-module cadence and stale-data rules remain pending. |
| M6-05/06/07/09 | Admin cohort view, aggregation/calculation support, selection logic and integration design from the contribution guide. Use only approved summaries, show missing/stale inputs and defer scoring until formula, weights and thresholds are approved. | Placeholder exists. Repository SRS records Suraji as later M6 coordinator and Vishmi as admin cohort contributor. Backend mode shows the unscored state without synthetic names. Cohort roll-up, input fields, weights and thresholds await the M6 owner. |

## Dependencies

- M1 provides X-02 funnel/referral/campaign events, deduplication and attribution semantics. M5 provides aggregate drop-off metrics.
- M2 owns Auth, server-managed roles, profiles, subscriptions, signup lifecycle and account access enforcement. M5 consumes a narrow set of fields and must coordinate actual moderation with M2.
- M3 provides approved vault entry and health counts only and stewards shared schema and migrations (X-01). Vault fields and keys stay inside M3.
- M4 provides X-13 category/outcome summaries, check counts and approved operational signals. Integrate feedback review using categories and verdict metadata. Checker messages, snippets, URLs and extracted contacts stay inside M4.
- M6 owners agree summary availability, aggregation and scoring. Current billing amounts and check frequency alone must not drive scores.
- Shared X-02 event contracts, X-04 CI, X-05 deployment, X-06 tests, X-07 seed data, X-08 Supabase ownership, X-10 error conventions and X-13 privacy allowlists inform integration. Keep existing designs and accessibility conventions (X-03/X-11).

Before enabling live data, confirm the target Supabase environment, review the migrations with the schema owner, and verify unauthenticated, ordinary, support and admin access. Verify excluded fields across APIs, exports, telemetry and logs. Test audit failure and retry semantics for writes, plus empty/error and production build checks.

## Remote and hosting review

Fetched GitHub `main` at `5277ebf` (PR #105). This is the same commit this feature branch started from. No merge or rebase was needed. The hosted pricing page returned HTTP 200 and displayed Sentinel, Guardian and Aegis. A public page cannot prove which commit Vercel deployed, which Supabase project it uses now, or that signed-in paths work.

| Module | Evidence from main | Implication for M5 |
| --- | --- | --- |
| M1 (Suraji) | Root and pricing screens are present. No merged M1 funnel/referral ingestion or agreed producer implementation found. | Funnel, attribution, conversion and journeys need the approved X-02 contract and actual events. |
| M2 | Auth, profile, subscription and entitlement APIs are implemented. PRs #88–89 added profile write/read, #81 added email OTP, and #50 added a draft billing ledger. M2 documents verified development subscription/RLS flows and mock billing. | The existing M5 overview and directory match the repository fields and verified-user pattern. Confirm the target project's profiles schema and roles before enabling them. Keep account suspension coordinated with M2. |
| M3 | PR #22 merged a working vault UI demo. M3 verification says server auth, durable encrypted storage and RLS are pending in this checkout. | The vault UI may be hosted. A reliable vault count still needs an approved summary. |
| M4 | Checker, feedback, history and usage APIs are present; PRs #61, #77, #93 and #101 cover durable wiring, usage, an RLS probe and the activity digest. PRs #103–105 update database counters and provider spend. Some applied migrations and verification runs are documented. | Use the X-13 summaries and coordinate an authorized aggregate or view. Personal usage endpoints are scoped to their caller. Do not infer deployed settings or directly consume raw checker data. |
| M5 | PR #23 merged the admin UI, RBAC gate and synthetic demo. Current overview and directory RPCs belong to this local branch. | Staff authorization, read APIs, audit, CSV, support storage, synthetic fixtures, and existing screen wiring can be developed locally. |
| M6 | PR #20 records Suraji as coordinator. No merged scoring backend was found. | Keep the existing unscored state until the team approves the formula and sources. |

### Dependency order and leader decisions

1. The directory, signup reports, exports, audit log, moderation and in-app support flows are implemented locally. The steward has confirmed shared-dev is the deployment database and there is no separate Supabase project for testing.
2. Before customer support rollout, complete M2 navigation review, the retention decision and M1 privacy wording confirmation. The customer page and API are enabled in backend mode (the default) and disabled only in `NEXT_PUBLIC_M5_MODE=demo`.
3. Confirm X-02 event definitions, approved identity joins and retention. M1 events remain browser-only, M3 counts are not persisted and M6 has no approved score interface.
4. Confirm anomaly thresholds, deliberate audit and support retention, intake limits and approved production verification steps.

### Local audit and frontend status

- Run `bash scripts/check-m5-sql-local.sh` to apply the M5 drafts in a temporary, network-isolated PostgreSQL container. It models the required Supabase auth schema and checks role enforcement, export attribution, direct-table privileges and failure when an audit insert is refused. It does not verify the configuration of a shared Supabase project.
- Audit access uses `GET /api/admin/audit-logs` for staff and `POST /api/admin/audit-logs` for admin-only CSV preparation. Both accept search, exact action, role, and inclusive UTC date filters. Reads are paginated. CSV requires filters that return at most 500 rows. A CSV event records server-side preparation, not receipt by the browser. General access denials and additional mutations remain to be logged. The standalone audit migration is the candidate for review, rather than the historical all-in-one draft.
- The admin console runs in backend mode by default (`NEXT_PUBLIC_M5_MODE` unset or `backend`): signups, subscriptions, product counts, operations counts, audit logs, user directory, tickets and checker category counts are read from the shared Supabase backend. No synthetic figures are rendered in backend mode; unsupported views (funnel, churn, cohorts, referrals, weekly buckets, component health, alerts, password-strength counts, failed sign-ins) show labelled `Unavailable` states. The synthetic demo is restored only when built with `NEXT_PUBLIC_M5_MODE=demo`. The overview CSV downloads aggregates from the audited API. A failed call shows an unavailable state. Backend mode also connects the audit and directory screens. The support inbox can list and resolve tickets. Replies use the in-app thread. Assignment remains unavailable.

## Local integration and migration order

Start with the existing approved M2 setup for profiles, subscriptions and Auth. Review the M5 drafts in this order:

1. `M5-migration-0001-overview-draft.sql` and `M5-migration-0002-directory-draft.sql`.
2. `M5-migration-0003-audit-draft.sql`, then `M5-migration-0004-directory-export-draft.sql` and `M5-migration-0005-support-draft.sql`.
3. `M5-migration-0006-monitoring-draft.sql` and `M5-migration-0007-overview-report-draft.sql`.
4. `M5-migration-0008-moderation-draft.sql`, `M5-migration-0009-support-conversations-draft.sql`, then `M5-migration-0010-product-metrics-draft.sql`.

5. Apply 0011, 0012 and 0013 in order on a fresh disposable database.

The canonical migrations are in [supabase/drafts/](../supabase/drafts/). The PostgreSQL script checks role boundaries, audit attribution, resolution idempotence, rollback on audit failure and pagination with generated accounts. `pnpm build` (backend by default) followed by `node scripts/check-m5-browser.cjs` exercises the actual Next.js routes and screens with loopback test Auth and database responses. Run the same script with `--disabled` after a `NEXT_PUBLIC_M5_MODE=demo pnpm build` build to verify the customer support release guard. Set `M5_CHROMIUM` if the Chromium executable is elsewhere.

Backend mode replaces demo accounts and logs in the directory and audit screens. Directory rows use the validated account projection and show unavailable checker/vault counts. Migration 0012 makes audit filters inclusive Asia/Colombo calendar dates and paginates. Both export the selected filters, up to 500 rows. Support-role attempts through the web API are audited; anonymous access remains denied at the gate and general denial logging still needs an agreed policy. The support read/resolution APIs are available locally. Backend mode connects the inbox to staff-only listing and resolution. Replies and threads are available. Customer navigation remains pending M2 review. Monitoring reads open ticket and audit counts from M5 tables only. Funnel, referral and checker analytics remain dependent on named team contracts.

## Safety score handoff

M5 owns the administrative cohort view and its privacy/availability labels. Suraji coordinates M6. Once M6 publishes the reviewed output schema and cohort definition, M5 can render approved cohort averages and distribution brackets. Treat absent or stale inputs as unavailable. Do not derive a score from plan price, payment status, or check frequency, and do not import individual vault secrets or raw checker messages. The exact formula, thresholds, selection rules and access scope remain for M6 review.

## Signup report and Windows preview

The selected 7-, 30-, or 90-day window is a Asia/Colombo calendar-day period including today through request time. The chart uses five-day buckets with a shorter final bucket when necessary. The breakdown groups these accounts by their **current recorded subscription status**, including no subscription, past due and suspended plan. It does not reconstruct historical transitions or prove account access was revoked. The overview CSV includes one section each for signup totals, buckets, statuses and the current monthly list-price estimate by tier. The audit entry and report snapshot are prepared by one database function.

From a Windows clone of the feature branch, open PowerShell with Node 24, pnpm 11.25.0 and Microsoft Edge installed:

```powershell
pnpm install --frozen-lockfile
# backend is the default; set NEXT_PUBLIC_M5_MODE=demo only for synthetic previews
$env:NEXT_PUBLIC_M5_MODE = "backend"
pnpm build
node scripts/check-m5-browser.cjs --preview
```

The script starts a loopback app and an isolated Supabase substitute, then opens a separate Edge window with a demo admin session. No Supabase keys or database account are needed. Close the preview tab to stop it. The automatic checks use the same substitute in headless mode. PostgreSQL checks use actual SQL in a separate, disposable container. Neither test path establishes permissions on the shared project.

A Git bundle can restore the unpublished branch on Windows with `git clone -b feat/m5-backend .\scamshield-m5.bundle scamshield-m5`. The clone's origin is initially the bundle, so it cannot accidentally push to the team's GitHub repository.


## Steward update

The shared-dev project is also the deployed database. The schema steward applied and verified all 13 migrations as of 11 December 2026. Migrations 0008, 0009, 0010 and 0013 are apply-once and must not be rerun. See [the technical handoff](M5-TECHNICAL-HANDOFF.md) for the complete ordered schema, grants, local validation and rollback plan. Local fixtures stay in the disposable container.

### 8 December migration follow-up

- M5-02 and M5-05 report registered customer accounts (staff excluded) and use Sri Lanka calendar days where a dashboard day range is selected. Funnel data still needs its own contract.
- M5-09 adds the proposed owner-only recovery for expired suspensions. It does not extend or restore paid access. M5-10 and M5-11 restrict full audit reads and exports to admins in proposed 0012 and in the app.
- M5-12 hides the priority filter and preserves ticket-owner and message deletion cascades pending the retention decision. Proposed 0011 clears deleted assignees while preserving tickets owned by other users.
- M5-17 now diagrams only implemented M5 tables and marks the proposed FK change. The steward handoff includes the two-account positive-path checklist and immutable migration ledger procedure.

- The signup filter excludes only admin and support roles. Missing role metadata and ordinary test accounts remain eligible. Migration 0013 is apply-once. Backend mode is the default on the shared deployment; set `NEXT_PUBLIC_M5_MODE=demo` only for isolated previews. Staff-role coverage still depends on owner-created staff accounts.
