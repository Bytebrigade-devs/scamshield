#!/usr/bin/env bash
# Run against a throwaway PostgreSQL container with no network or published ports.
set -euo pipefail
cd "$(dirname "$0")/.."

container="$(docker run -d --rm --network none -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=scamshield_m5_local postgres:16-alpine)"
trap 'docker stop "$container" >/dev/null' EXIT
for attempt in {1..30}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then
    break
  fi
  sleep 1
done

{
  cat <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key, email varchar, raw_app_meta_data jsonb, created_at timestamptz default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create table public.profiles (user_id uuid primary key, first_name text, last_name text);
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000001', 'admin@example.test', '{"role":"admin"}'),
  ('00000000-0000-0000-0000-000000000002', 'support@example.test', '{"role":"support"}'),
  ('00000000-0000-0000-0000-000000000003', 'customer@example.test', '{}');
insert into public.profiles values ('00000000-0000-0000-0000-000000000003', 'Test', 'Customer');
SQL
  cat docs/m2-new-project-setup.sql supabase/drafts/M5-migration-0001-overview-draft.sql supabase/drafts/M5-migration-0002-directory-draft.sql supabase/drafts/M5-migration-0003-audit-draft.sql supabase/drafts/M5-migration-0004-directory-export-draft.sql supabase/drafts/M5-migration-0005-support-draft.sql supabase/drafts/M5-migration-0006-monitoring-draft.sql supabase/drafts/M5-migration-0007-overview-report-draft.sql supabase/drafts/M5-migration-0008-moderation-draft.sql supabase/drafts/M5-migration-0009-support-conversations-draft.sql supabase/drafts/M5-migration-0010-product-metrics-draft.sql supabase/drafts/M5-migration-0011-support-assignee-delete-draft.sql supabase/drafts/M5-migration-0012-audit-and-calendar-draft.sql supabase/drafts/M5-migration-0013-expired-suspension-recovery-draft.sql
  cat <<'SQL'
insert into public.subscriptions (user_id, plan, status, billing_cycle, started_at, renews_at)
values ('00000000-0000-0000-0000-000000000003', 'guardian', 'active', 'monthly', now() - interval '1 day', now() + interval '1 day');

insert into public.support_tickets (id, ticket_number, user_email, subject, category, internal_notes)
values ('00000000-0000-0000-0000-000000000010', 'SUP-TEST', 'customer@example.test', 'Test ticket', 'General', 'Private notes'),
       ('00000000-0000-0000-0000-000000000011', 'SUP-FAIL', 'customer@example.test', 'Rollback ticket', 'General', null);

-- Isolate additional signup fixtures so the rest of the harness retains its baseline.
begin;
insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-000000000081', 'customer-role@example.test', '{"role":"customer"}'),
  ('00000000-0000-0000-0000-000000000082', 'no-metadata@example.test', null),
  ('00000000-0000-0000-0000-000000000083', 'normalized-staff@example.test', '{"role":" SUPPORT "}');
insert into public.subscriptions (user_id, plan, status, billing_cycle, started_at, renews_at)
values ('00000000-0000-0000-0000-000000000001', 'guardian', 'active', 'monthly', now() - interval '1 day', now() + interval '1 day'),
       ('00000000-0000-0000-0000-000000000002', 'sentinel', 'trialing', null, now() - interval '1 day', now() + interval '1 day');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$
declare
  report jsonb := public.m5_signup_report(7);
begin
  if public.m5_signup_count(7) is distinct from 3
    or (report ->> 'signupCount')::integer is distinct from 3
    or (select sum((bucket ->> 'count')::integer) from jsonb_array_elements(report -> 'buckets') as bucket) is distinct from 3
    or report -> 'statuses' is distinct from '{"active":1,"not_subscribed":2}'::jsonb
  then raise exception 'Signup report must include customers and exclude admin/support consistently'; end if;
end $$;
rollback;

set role anon;
do $$ begin
  begin
    perform public.m5_read_audit_logs('', null, null, null, null, 1, false);
    raise exception 'Anonymous audit read succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
set request.jwt.claims = '{"app_metadata":{"role":"admin"}}';
do $$ begin
  begin
    perform public.m5_active_subscription_mix();
    raise exception 'Customer overview succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.m5_user_directory('', null, null, 1);
    raise exception 'Customer directory read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.m5_read_audit_logs('', null, null, null, null, 1, false);
    raise exception 'Customer audit read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.m5_list_support_tickets(null, 1);
    raise exception 'Customer ticket list succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.m5_resolve_support_ticket('00000000-0000-0000-0000-000000000010');
    raise exception 'Customer ticket resolution succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
do $$ begin
  if (select count(*) from public.m5_user_directory('test customer', 'guardian', 'active', 1)) <> 1
    or (public.m5_active_subscription_mix() ->> 'guardian')::integer is distinct from 1
    or public.m5_signup_count(7) is distinct from 1 then
    raise exception 'Unexpected directory or subscription summary';
  end if;
  begin
    perform public.m5_read_audit_logs('', null, null, null, null, 1, false);
    raise exception 'Support full audit read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.m5_read_audit_logs('', null, null, null, null, 1, true);
    raise exception 'Support audit export succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.m5_export_user_directory('', null, null);
    raise exception 'Support user directory export succeeded';
  exception when insufficient_privilege then null;
  end;
  perform public.m5_record_export_denial('User directory');
  if (select count(*) from public.m5_list_support_tickets('Open', 1)) <> 2
    or (select to_jsonb(ticket) ? 'internal_notes' from public.m5_list_support_tickets('Open', 1) as ticket limit 1) then
    raise exception 'Ticket list included private notes or omitted records';
  end if;
  if (public.m5_operations_summary() ->> 'openSupportRequests')::integer is distinct from 2 then
    raise exception 'Operations summary did not include open tickets';
  end if;
  if not public.m5_resolve_support_ticket('00000000-0000-0000-0000-000000000010')
    or not public.m5_resolve_support_ticket('00000000-0000-0000-0000-000000000010') then
    raise exception 'Ticket resolution or retry failed';
  end if;
  if (public.m5_operations_summary() ->> 'openSupportRequests')::integer is distinct from 1
    or (public.m5_operations_summary() ->> 'auditEventsToday')::integer is distinct from 2 then
    raise exception 'Operations summary did not reflect audit and resolution';
  end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$ begin
  if (select count(*) from public.m5_read_audit_logs('SUP-TEST', 'support', 'TICKET_RESOLVED', null, null, 1, false)) <> 1 then
    raise exception 'Ticket resolution was not audited exactly once';
  end if;
  if has_table_privilege(current_user, 'public.audit_logs', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'Authenticated role has direct audit privileges';
  end if;
  perform public.m5_read_audit_logs('', null, null, null, null, 1, true);
  if (select count(*) from public.m5_export_user_directory('', 'guardian', 'active')) <> 1 then
    raise exception 'Directory export did not honor filters';
  end if;
  if (select count(*) from public.m5_read_audit_logs('admin@example', 'admin', 'CSV_METRICS_EXPORT', null, null, 1, false)) <> 2 then
    raise exception 'Missing export audit record';
  end if;
end $$;

reset role;
do $$ begin
  if (select count(*) from public.audit_logs where admin_id = '00000000-0000-0000-0000-000000000001') <> 2 then
    raise exception 'Audit actor was not bound to the authenticated id';
  end if;
end $$;

-- A forced audit write failure must also stop the export.
alter table public.audit_logs add constraint local_test_block_export
  check (action not in ('CSV_METRICS_EXPORT', 'TICKET_RESOLVED')) not valid;
set role authenticated;
do $$ begin
  begin
    perform public.m5_read_audit_logs('', null, null, null, null, 1, true);
    raise exception 'Audit export succeeded after audit insert failed';
  exception when check_violation then null;
  end;
  begin
    perform public.m5_resolve_support_ticket('00000000-0000-0000-0000-000000000011');
    raise exception 'Ticket resolution succeeded after audit insert failed';
  exception when check_violation then null;
  end;
  if (select count(*) from public.m5_list_support_tickets('Open', 1)) <> 1 then
    raise exception 'Ticket change committed despite audit failure';
  end if;
end $$;
reset role;
alter table public.audit_logs drop constraint local_test_block_export;
SQL
  cat scripts/m5-synthetic-fixtures.sql scripts/m5-synthetic-fixtures.sql
  cat <<'SQL'
set role authenticated;
\timing on
select public.m5_signup_report(90) ->> 'signupCount' as signup_report_count;
select count(*) as filtered_ticket_page from public.m5_list_support_tickets(null, 1, 'Synthetic', 'Billing', null);
select count(*) as filtered_audit_page from public.m5_read_audit_logs('Synthetic entry', null, null, null, null, 30, false);
select count(*) as directory_page_with_lookahead
from public.m5_user_directory('synthetic-', null, null, 40);
do $$ begin
  if (select count(*) from public.m5_user_directory('synthetic-', null, null, 40)) <> 51 then
    raise exception 'Directory paging failed at 3,000 synthetic accounts';
  end if;
  if (public.m5_signup_report(90) ->> 'signupCount')::integer is distinct from public.m5_signup_count(90)
    or (select sum((bucket ->> 'count')::integer) from jsonb_array_elements(public.m5_signup_report(90) -> 'buckets') as bucket) <> public.m5_signup_count(90)
    or (select sum(value::integer) from jsonb_each_text(public.m5_signup_report(90) -> 'statuses')) <> public.m5_signup_count(90) then
    raise exception 'Signup chart, status and total did not reconcile';
  end if;
  if public.m5_export_overview(30) -> 'subscriptions' ->> 'guardian' is null then
    raise exception 'Overview export did not return plan counts';
  end if;
  if (select count(*) from public.m5_read_audit_logs('Overview', 'admin', 'CSV_METRICS_EXPORT', null, null, 1, false)) <> 1 then
    raise exception 'Overview export did not append audit record';
  end if;
  begin
    perform public.m5_export_user_directory('synthetic-', null, null);
    raise exception 'Directory export exceeded the record limit';
  exception when program_limit_exceeded then null;
  end;
end $$;
\timing off
reset role;
create table public.subscription_payments (
  simulated boolean, currency text, status text, amount_lkr integer, created_at timestamptz
);
create table public.scam_checks (created_at timestamptz, category_id text, analysis_status text, reason text);
insert into public.subscription_payments values
  (true,'LKR','succeeded',490,now()), (false,'LKR','succeeded',999,now());
insert into public.scam_checks values (now(),'phishing','limited','must never leave M4');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$
declare ticket uuid;
begin
  ticket := public.m5_open_ticket('Test request','General','First customer message');
  perform public.m5_reply_ticket(ticket,false,'Second customer message');
  if (select count(*) from public.m5_support_thread(ticket,false,1)) <> 2 then
    raise exception 'Customer conversation missing messages';
  end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  if exists(select 1 from public.m5_my_tickets(1) where id = ticket) then
    raise exception 'Customer list leaked another user ticket';
  end if;
  begin
    perform public.m5_support_thread(ticket,false,1);
    raise exception 'Nonowner accessed thread with customer mode';
  exception when insufficient_privilege then null;
  end;
  perform public.m5_reply_ticket(ticket,true,'Staff response');
  perform public.m5_resolve_support_ticket(ticket);
  begin
    perform public.m5_reply_ticket(ticket,true,'Too late');
    raise exception 'Resolved ticket accepted a reply';
  exception when object_not_in_prerequisite_state then null;
  end;
  if not exists (select 1 from public.m5_read_audit_logs('', 'admin','TICKET_REPLIED',null,null,1,false)) then
    raise exception 'Staff reply lacked audit';
  end if;
  if public.m5_product_metrics(7) #>> '{billing,totalLkr}' <> '490'
    or public.m5_product_metrics(7) #>> '{checker,count}' <> '1'
    or public.m5_product_metrics(7)::text like '%must never leave%' then
    raise exception 'Aggregate metric was incorrect or exposed raw content';
  end if;
  begin
    perform public.m5_moderate_subscription(
      '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','suspend','Attempt');
    raise exception 'Authenticated role invoked service-only function';
  exception when insufficient_privilege then null;
  end;
end
$$;
set role service_role;
do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000001';
  supporter uuid := '00000000-0000-0000-0000-000000000002';
  customer uuid := '00000000-0000-0000-0000-000000000003';
begin
  if public.m5_moderate_subscription(supporter,customer,'suspend','Denied') <> 'denied' then
    raise exception 'Support was allowed to suspend';
  end if;
  if public.m5_moderate_subscription(admin,customer,'suspend','Local test reason') <> 'updated'
    or public.m5_moderate_subscription(admin,customer,'suspend','Retry') <> 'already' then
    raise exception 'Suspension or retry failed';
  end if;
  if public.m5_moderate_subscription(admin,customer,'reactivate','Local test review') <> 'updated' then
    raise exception 'Reactivation failed';
  end if;
end
$$;
reset role;
alter table public.audit_logs add constraint local_test_block_moderation
  check (action <> 'ACCOUNT_SUSPENDED') not valid;
set role service_role;
do $$ begin
  begin
    perform public.m5_moderate_subscription('00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000003','suspend','Audit failure test');
    raise exception 'Moderation succeeded after audit was refused';
  exception when check_violation then null;
  end;
end $$;
reset role;
do $$ begin
  if (select status from public.subscriptions where user_id = '00000000-0000-0000-0000-000000000003')
    is distinct from 'active' then raise exception 'Moderation did not roll back'; end if;
end $$;
alter table public.audit_logs drop constraint local_test_block_moderation;
set role service_role;
select public.m5_moderate_subscription('00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000003','suspend','Test changed expiry');
reset role;
update public.subscriptions set renews_at = now() - interval '5 minutes'
  where user_id = '00000000-0000-0000-0000-000000000003';
set role service_role;
do $$ begin
  if public.m5_moderate_subscription('00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000003','reactivate','Expired') <> 'conflict' then
    raise exception 'Reactivation granted invalid access';
  end if;
end $$;
  do $$ begin
    begin
      perform public.m5_recover_expired_suspension('00000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000003','Forbidden service role');
      raise exception 'Service role accessed steward recovery';
    exception when insufficient_privilege then null;
    end;
  end $$;
reset role;
do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000001';
  target uuid := '00000000-0000-0000-0000-000000000003';
  before_row public.subscriptions%rowtype;
  after_row public.subscriptions%rowtype;
begin
  select * into before_row from public.subscriptions where user_id = target;
  alter table public.audit_logs add constraint local_test_block_recovery
    check (action <> 'EXPIRED_SUSPENSION_RECOVERED') not valid;
  begin
    perform public.m5_recover_expired_suspension(admin,target,'Force audit rollback');
    raise exception 'Recovery succeeded after audit insert failed';
  exception when check_violation then null;
  end;
  if not exists (select 1 from public.subscriptions where user_id = target and status = 'suspended')
    or not exists(select 1 from public.m5_subscription_suspensions where user_id = target)
  then raise exception 'Recovery rollback failed'; end if;
  alter table public.audit_logs drop constraint local_test_block_recovery;
  perform public.m5_recover_expired_suspension(admin,target,'Approved local recovery');
  select * into after_row from public.subscriptions where user_id = target;
  if after_row.status <> 'cancelled' or after_row.renews_at is distinct from before_row.renews_at
     or after_row.started_at is distinct from before_row.started_at or after_row.renews_at > now()
     or exists(select 1 from public.m5_subscription_suspensions where user_id = target)
     or not exists(select 1 from public.audit_logs where action = 'EXPIRED_SUSPENSION_RECOVERED' and admin_id = admin and target_user_id = target)
  then raise exception 'Recovery changed entitlement or lacked audit'; end if;
end $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000090');
update public.support_tickets set assigned_to='00000000-0000-0000-0000-000000000090' where ticket_number='SUP-TEST';
delete from auth.users where id='00000000-0000-0000-0000-000000000090';
do $$ begin
  if not exists(select 1 from public.support_tickets where ticket_number='SUP-TEST' and assigned_to is null)
  then raise exception 'Deleting an assignee did not keep the ticket'; end if;
end $$;

insert into public.audit_logs(admin_email,admin_role,action,target_identifier,details,created_at)
values ('admin@example.test','admin','LOCAL_CALENDAR_TEST','before','test','2026-12-08 18:29:59+00'),
       ('admin@example.test','admin','LOCAL_CALENDAR_TEST','after','test','2026-12-08 18:30:00+00');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$ begin
  if (select array_agg(target_identifier) from public.m5_read_audit_logs('',null,
    'LOCAL_CALENDAR_TEST','2026-12-09','2026-12-09',1,false)) is distinct from array['after']
  then raise exception 'Colombo audit midnight boundary was incorrect'; end if;
end $$;
reset role;
select 'M5 PostgreSQL checks passed' as result;
SQL
} | docker exec -i "$container" psql -h 127.0.0.1 -U postgres -d scamshield_m5_local -X -v ON_ERROR_STOP=1
