-- Repeatable fixture for the disposable database created by check-m5-sql-local.sh.
-- Dates are relative to the run. Generated identities use reserved example.test.
begin;
do $$ begin
  if current_database() <> 'scamshield_m5_local' then
    raise exception 'Synthetic fixtures require the isolated scamshield_m5_local database';
  end if;
end $$;

insert into auth.users (id, email, raw_app_meta_data, created_at)
select md5('m5-fixture-account-' || n)::uuid, 'synthetic-' || n || '@example.test', '{}',
  now() - make_interval(hours => (n % 90) * 24 + (n % 23))
from generate_series(1, 3000) as fixture(n)
on conflict (id) do nothing;

insert into public.profiles (user_id, first_name, last_name)
select md5('m5-fixture-account-' || n)::uuid, 'Synthetic', 'Account ' || n
from generate_series(1, 3000) as fixture(n)
on conflict (user_id) do nothing;

insert into public.subscriptions (user_id, plan, status, billing_cycle, started_at, renews_at)
select md5('m5-fixture-account-' || n)::uuid,
  case when n % 5 = 0 then 'sentinel' else (array['sentinel', 'guardian', 'aegis'])[1 + n % 3] end,
  (array['trialing', 'active', 'cancelled', 'past_due', 'suspended'])[1 + n % 5],
  case when n % 5 <> 0 then 'monthly' end, now() - interval '1 day',
  now() + case when n % 5 = 0 then interval '6 days' else interval '29 days' end
from generate_series(1, 2400) as fixture(n)
on conflict (user_id) do nothing;

insert into public.support_tickets (id, ticket_number, user_id, user_email, subject, category, status, priority, created_at)
select md5('m5-fixture-ticket-' || n)::uuid, 'SUP-SYNTHETIC-' || n,
  md5('m5-fixture-account-' || n)::uuid, 'synthetic-' || n || '@example.test', 'Synthetic request ' || n,
  (array['Billing', 'Scam Feedback', 'Vault Access', 'General'])[1 + n % 4],
  (array['Open', 'In Progress', 'Resolved'])[1 + n % 3],
  (array['High', 'Medium', 'Low'])[1 + n % 3], now() - make_interval(hours => n)
from generate_series(1, 900) as fixture(n)
on conflict (id) do nothing;

insert into public.audit_logs (id, admin_id, admin_email, admin_role, action, target_identifier, details, created_at)
select md5('m5-fixture-audit-' || n)::uuid, null, 'synthetic-staff@example.test', 'admin',
  'FIXTURE_ACTIVITY', 'Synthetic entry ' || n, 'Generated for isolated performance testing.',
  now() - make_interval(mins => n)
from generate_series(1, 3200) as fixture(n)
on conflict (id) do nothing;
commit;
