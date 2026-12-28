# ScamShield Module 5 technical handoff

**Owner:** Vishmi Himaya
**Target for steward review:** `scamshield-shared-dev` (`gcqfwynvtjjokndpturf`). Development and the deployed Vercel app share this target. The old project beginning with `xegq` is out of scope. The schema steward applied and verified all 13 numbered migrations on shared-dev as of 11 December 2026, including the audit SQL (FR05). The schema steward controls review, backups, application and release. Do not seed the shared project.

## Resolved permissions (M5-OD-01)

| Operation | Support | Administrator |
| --- | --- | --- |
| Read revenue | Allowed, read-only | Allowed |
| Suspend a subscription | Denied | Allowed with a reason |
| Reactivate an eligible subscription | Denied | Allowed with a reason |

FR04 suspension blocks checker access. Login and read-only history remain available.

## Apply order and dependencies

Review all files under [supabase/drafts](../supabase/drafts/) before applying. Each file has a transaction. Use the existing M2 profiles/subscriptions and Supabase Auth objects first. M4 checker and M2 payment ledger are optional sources for 0010.

The obsolete all-in-one schema was removed. The canonical numbered migrations are in [supabase/drafts/](../supabase/drafts/).

| Order | Filename | Functionality |
| --- | --- | --- |
| 0001 | `M5-migration-0001-overview-draft.sql` | Paid-plan snapshot and basic signup count |
| 0002 | `M5-migration-0002-directory-draft.sql` | Staff directory projection and paging |
| 0003 | `M5-migration-0003-audit-draft.sql` | Audit table, staff read, audited CSV, export denial |
| 0004 | `M5-migration-0004-directory-export-draft.sql` | Audited directory CSV |
| 0005 | `M5-migration-0005-support-draft.sql` | Support tickets, staff lists, transaction for resolution |
| 0006 | `M5-migration-0006-monitoring-draft.sql` | Open ticket and audit counts |
| 0007 | `M5-migration-0007-overview-report-draft.sql` | Signup charts, statuses and audited overview export |
| 0008 | `M5-migration-0008-moderation-draft.sql` | Subscription snapshot and service-only moderation |
| 0009 | `M5-migration-0009-support-conversations-draft.sql` | Owner-only help requests and conversations, staff replies |
| 0010 | `M5-migration-0010-product-metrics-draft.sql` | Aggregate simulated payment and checker statistics |
| 0011 | `M5-migration-0011-support-assignee-delete-draft.sql` | Assignee FK with ON DELETE SET NULL |
| 0012 | `M5-migration-0012-audit-and-calendar-draft.sql` | Admin-only audit access and Asia/Colombo reporting dates |
| 0013 | `M5-migration-0013-expired-suspension-recovery-draft.sql` | SQL-owner-only recovery procedure |

## Tables, keys and constraints

| Table | Columns and types | Keys, constraints and indexes |
| --- | --- | --- |
| `public.audit_logs` | `id uuid`, `admin_id uuid`, `admin_email text`, `admin_role text`, `action text`, `target_user_id uuid`, `target_identifier text`, `details text`, `ip_address text`, `user_agent text`, `created_at timestamptz` | PK `id` with generated UUID. Actor id has no FK so historical attribution survives deletion. Role is admin/support. Actor email, role, action, target identifier, details and creation time are required. Index on `created_at desc, id desc`. The current functions leave IP and agent null. |
| `public.support_tickets` | `id uuid`, `ticket_number text`, `user_id uuid`, `user_email text`, `subject text`, `category text`, `status text`, `priority text`, `internal_notes text`, `assigned_to uuid`, `created_at timestamptz`, `updated_at timestamptz` | PK `id` with generated UUID, unique ticket number, owner FK to `auth.users(id)` with cascade. Assignee FK to Auth users. Category is Billing, Scam Feedback, Vault Access or General. Status is Open, In Progress or Resolved. Priority is High, Medium or Low. Defaults are Open and Medium. Indexes on creation/id and owner/creation/id. Notes and assignment are reserved and are excluded from current APIs. |
| `public.support_messages` | `id uuid`, `ticket_id uuid`, `author_id uuid`, `author_type text`, `body text`, `created_at timestamptz` | PK `id` with generated UUID. Ticket FK cascades and is required. Author FK to Auth users sets null on deletion. Author type is customer or staff. Trimmed body length is 1–4,000. Index on `ticket_id, created_at, id`. |
| `public.m5_subscription_suspensions` | `user_id uuid`, `previous_status text`, `plan text`, `billing_cycle text`, `started_at timestamptz`, `renews_at timestamptz`, `cancelled_at timestamptz` | PK and cascading FK on `user_id` to `public.subscriptions(user_id)`. Previous status is active, trialing, cancelled or past_due. Plan and start are required. Contains one restore snapshot for a suspended subscription. |

All four tables enable RLS and revoke direct access from anonymous, authenticated and service-role clients. There are no permissive table policies. Approved operations use narrowly scoped `SECURITY DEFINER` functions with a fixed empty search path and qualified DB references. Review function ownership and grants as part of the migration. Customer ownership and staff roles are checked inside procedures. A verified bearer session identifies customer callers, and staff routes recheck the verified session and server-owned role.

## Procedures and workflows

- Directory and reports use `m5_user_directory`, `m5_export_user_directory`, `m5_active_subscription_mix`, `m5_signup_count`, `m5_signup_report`, `m5_export_overview`, `m5_operations_summary` and `m5_product_metrics`. Under 0012 only administrators can read or export full audit rows. `m5_read_audit_logs` rechecks the role. `m5_record_export_denial` still records denied support exports. Audit dates include both selected Sri Lanka dates. Timestamps are stored as timestamptz and CSV retains the timestamp offset. Reports use counts and omit sensitive fields. CSV preparation and its audit row are transactional.
- Customer flow uses `m5_open_ticket`, `m5_my_tickets`, `m5_support_thread` and `m5_reply_ticket`. The first message and ticket are stored in one transaction. Customers can list and reply to their own tickets. Staff use `m5_list_support_tickets`, the staff conversation mode and `m5_resolve_support_ticket`. A staff reply changes the ticket to In Progress. Resolved tickets reject replies. Staff replies and resolution append audit records in the same transaction. Audit records omit reply body and secrets. Customer actions carry an immutable message author and timestamp while the conversation exists. Replies stay in the in-app thread.
- The approved administrator-only moderation flow uses `m5_moderate_subscription`. Only the backend's existing service-role client can invoke it. The HTTP route passes the actor ID from verified Auth and the SQL rechecks the actor's current role. Suspension locks the existing subscription, stores the original fields and sets its M2 status to suspended. This blocks new checker activity via M2 entitlement, while login and read-only history remain available. Reactivation restores the prior status only when the original plan, cycle and timestamps match and the entitlement is still valid. It refuses expired, externally altered, missing and past-due restore states. It does not extend dates or create subscriptions. Support attempts are denied and audited.
- Role provisioning proposal. The steward or a designated account admin verifies the intended staff UUID and requested role against a team-approved list. Use the Supabase Auth Admin API from a controlled server-side session to merge `role` into `app_metadata` while preserving other metadata. Do not use `user_metadata` or create a public role-setting endpoint. Record approval, actor, target, old and new role and time in the steward's change log, refresh sessions, and verify ordinary/staff access. For revocation remove the role and verify the DB function checks immediately. No user roles have been modified by this branch.

## Overview data and privacy

| Metric | Source and meaning |
| --- | --- |
| Signups | Registered customer accounts (staff excluded) created in the selected Asia/Colombo calendar-day window, including today through the request time. Five-day buckets, plus a shorter last bucket when needed. Status groups use current recorded subscription status. Both signup functions exclude only normalized admin and support roles from Auth app metadata. Accounts with missing metadata or a missing role are included. Test accounts without an excluded staff role are included. |
| Active subscriptions and estimated revenue | `subscriptions`, currently active and within original dates. Monthly list price multiplied by active count, independent of real or simulated charges. |
| Simulated billed totals | Sum and count of succeeded, simulated LKR rows in `subscription_payments`. Missing ledger is unavailable. |
| Checker | Count retained `scam_checks` in the selected window with groups by `category_id` and `analysis_status`. Queries use only those fields and `created_at`. Reason, highlights, findings excerpts and history snippets are never selected by M5. Retained counts may differ from lifetime activity. |
| Operations | Open/in-progress ticket count and audit count for the current Sri Lanka calendar date. |
| Unavailable / synthetic | M1 funnel/referral data is browser-local, M3 vault counts are not persistent, and M6 score is awaiting integration. Alert criteria and historical cohort definitions still need approval. Unsupported views remain labelled demo or unavailable. |

Staff API responses carry no database keys. The server verifies every staff request. The browser cannot grant staff roles or write the audit table. Reasons are required for moderation. Audit events record the actor, action, target, time and a bounded reason without fabricated IPs. Do not enter credentials, vault contents or raw checker messages in free-text support or moderation fields. A retention schedule, review of abuse/rate limits for customer intake, and an approved trusted IP source remain rollout decisions.

## Approvals and customer wording

- M2: Review customer support navigation before release. The page and all customer ticket endpoints are enabled in backend mode (default) and disabled in demo mode, and the account navigation has no support link. Verify the suspend/restore contract, stale/legacy suspensions and checker entitlement in isolation. Existing M2 writes compare previous state so a concurrent suspension survives stale checkout or cancellation.
- M1: Review the proposed customer wording **“Tell us how we can help. Keep passwords, codes, vault entries, and scam message text out of your request.”** Confirm labels for category, subject and reply before publishing navigation.
- Steward and team: Approve grants, admin/support roles, in-app replies, lifecycle/retention and handling of older records. Confirm the schemas of the ledger and checker sources. Backend mode is the default; review the ordered SQL and access checks before expanding live staff accounts and support rollout.

## Verification and rollback

Run `bash scripts/check-m5-sql-local.sh` in the isolated Docker setup. It checks cross-account isolation, roles, rollback when audit insertion fails, ticket replies/resolution, invalid reactivation, and aggregate privacy. Run the admin/subscription tests, lint and typecheck. Build with the default backend mode (`NEXT_PUBLIC_M5_MODE=backend` or unset) and run `node scripts/check-m5-browser.cjs` against synthetic Auth/RPC responses. A browser test with stubs does not prove live Supabase permissions.

Before any approved application, make a backup and review Auth claims, existing object signatures and exact M2/M4 schema state. Verify public, ordinary-customer, support and admin access with separately approved accounts. Coordinate this on shared-dev because it serves the deployed application. If rollout fails, first disable the new application routes or restore the previous app version with the steward. Disable new procedure execute grants in reverse dependency order and preserve M5 data for review. Do not drop audit or support records as a first response. For a corrective-only rollback, reverse 0013–0011 with reviewed SQL, preserve audit history, and verify installed definitions against the 340e7bc baseline. Restore the prior assignee FK only after checking for concurrent data changes. Removing the recovery function does not change already recovered subscriptions; review them individually. Remove no M2/M4 objects. Never blanket-reactivate users as rollback.

## Migration tracking and repeat execution

Treat all 13 applied files and their recorded SHA256 hashes as immutable. Skip 0001 through 0013 on shared-dev. On a fresh database, install the prerequisite M2 schema first, then apply 0001 through the latest approved migration exactly once. Migrations 0008, 0009, 0010 and 0013 are apply-once files and must never be rerun. Their plain CREATE statements can fail on a second run. A corrective migration does not make those files rerunnable. If the applied state is unclear after a failure, inspect the migration history, object signatures and constraints before proceeding. Do not replay a successful migration or drop objects to clear duplicate errors. Rebuild a disposable local database from scratch when testing a full reinstall.

## Expired-suspension recovery

M2 rejects checkout for both suspended and past-due subscriptions. An expired cancelled subscription has no checker entitlement, but M2 lets its owner buy a new plan through normal checkout. The recovery procedure therefore changes the expired suspended row to cancelled, retaining the original start, expiry, plan and billing cycle. It fills a missing cancellation timestamp and removes any stale restore snapshot. The operation locks one subscription row and writes an audit record in the same transaction. If the audit insert fails, the status and snapshot remain unchanged. A second invocation refuses the now-cancelled row.

The steward must separately approve the action, target UUID, reason and attributed admin UUID. Only the function owner or database administrator can run it. There is no HTTP endpoint and no execute grant for service_role, authenticated, or anon. Use a transaction and verify the exact target, status and expiry before commit. Example for steward review only:

```sql
begin;
select user_id, status, plan, started_at, renews_at
from public.subscriptions where user_id = '<approved-target-uuid>';
select public.m5_recover_expired_suspension(
  '<approved-admin-uuid>', '<approved-target-uuid>', '<approved-change-reference>');
select user_id, status, plan, started_at, renews_at
from public.subscriptions where user_id = '<approved-target-uuid>';
select action, admin_id, target_user_id, created_at
from public.audit_logs where target_user_id = '<approved-target-uuid>'
  and action = 'EXPIRED_SUSPENSION_RECOVERED' order by created_at desc limit 1;
rollback;
```

The sample rolls back by default. For a separately authorized recovery, confirm cancelled status, unchanged expired dates, no checker entitlement and one matching audit row before committing. Test checkout with an approved account only. Do not change paid dates to resolve a suspension.

## Positive-path verification for the steward

Backend mode is the default on the shared deployment. Set `NEXT_PUBLIC_M5_MODE=demo` only for an isolated synthetic preview. Customer support also awaits M2 navigation review, the retention decision and M1 privacy wording confirmation. Run the following only after written approval for the two identities, test records and environment. Use an approved isolated client and record results without copying credentials, ticket contents or personal data.

1. Prepare one approved admin and one approved support account, with roles assigned through the controlled Auth Admin workflow. Verify each account signs in and the other role's privileges are absent.
2. As both roles, open the directory and search for the two approved accounts. Verify rows contain only the approved projection. Confirm support cannot export.
3. As admin, check the audit list and export an approved narrow date range. Verify the export audit row and the Sri Lanka midnight boundary. As support, confirm the sidebar link is hidden and direct read and export requests return 403.
4. In customer mode, use one approved account to create a fictional ticket and post a reply. Verify the other account cannot read it via customer routes. As support, list and reply to the ticket, then resolve it. Verify the customer can see the staff reply and resolved status. As admin, verify reply and resolution audit rows omit message bodies.
5. With approval, use the support account as the target of a still-valid disposable subscription. As admin, suspend it with a test reason and verify new scam checks are blocked while sign-in and history remain available. Confirm the support account cannot suspend or reactivate, then reactivate as admin before expiry. Verify the exact original plan, status and expiry return and both actions appear in audit.
6. Verify an expired suspension recovery only in a local fixture unless that specific action and target are separately approved. Confirm an expired plan stays unusable. Record outcomes, reconcile approved test records under the retention policy, and leave the deployment untouched.

## Retention and approvals

Migration 0011 only changes deletion of a staff assignee. The customer-to-ticket and ticket-to-message cascades stay in place pending a team privacy and retention decision. Confirm the retention decision and agree on the recovery workflow before rollout. Do not create live accounts or test data until explicitly approved.
