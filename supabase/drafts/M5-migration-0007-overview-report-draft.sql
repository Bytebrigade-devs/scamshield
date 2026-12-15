-- Draft. Apply after m5-overview-migration.sql and m5-audit-migration.sql.
begin;

create or replace function public.m5_signup_report(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  range_start timestamptz;
  bucket_count integer;
begin
  if not exists (
    select 1 from auth.users as actor where actor.id = auth.uid()
      and lower(btrim(actor.raw_app_meta_data ->> 'role')) in ('admin', 'support')
  ) then
    raise exception 'Verified staff role required' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Invalid signup window' using errcode = '22023';
  end if;
  range_start := now() - make_interval(hours => p_days * 24);
  bucket_count := (p_days + 4) / 5;

  return (
    with registrations as (
      select least(bucket_count - 1,
        floor(extract(epoch from (account.created_at - range_start)) / 432000)::integer
      ) as bucket, coalesce(subscription.status, 'not_subscribed') as status
      from auth.users as account
      left join public.subscriptions as subscription on subscription.user_id = account.id
      where account.created_at >= range_start and account.created_at <= now()
    ), buckets as (
      select sequence.bucket,
        range_start + make_interval(hours => sequence.bucket * 120) as start_at,
        least(now(), range_start + make_interval(hours => (sequence.bucket + 1) * 120)) as end_at,
        count(registration.bucket) as count
      from generate_series(0, bucket_count - 1) as sequence(bucket)
      left join registrations as registration on registration.bucket = sequence.bucket
      group by sequence.bucket
    ), statuses as (
      select status, count(*) as count from registrations group by status
    )
    select jsonb_build_object(
      'signupCount', (select count(*) from registrations),
      'asOf', now(),
      'buckets', (select jsonb_agg(
        jsonb_build_object('startAt', start_at, 'endAt', end_at, 'count', count) order by bucket
      ) from buckets),
      'statuses', coalesce((select jsonb_object_agg(status, count) from statuses), '{}'::jsonb)
    )
  );
end;
$$;

create or replace function public.m5_export_overview(p_days integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text;
  report jsonb;
begin
  select coalesce(account.email, '') into actor_email
    from auth.users as account where account.id = actor_id
      and lower(btrim(account.raw_app_meta_data ->> 'role')) = 'admin';
  if not found then
    raise exception 'Verified administrator required' using errcode = '42501';
  end if;

  select jsonb_build_object('signups', public.m5_signup_report(p_days),
    'subscriptions', public.m5_active_subscription_mix()) into report;
  insert into public.audit_logs (admin_id, admin_email, admin_role, action, target_identifier, details)
    values (actor_id, actor_email, 'admin', 'CSV_METRICS_EXPORT', 'Overview',
      'Prepared signup totals and list-price monthly revenue estimate.');
  return report;
end;
$$;

revoke all on function public.m5_signup_report(integer) from public, anon, authenticated;
revoke all on function public.m5_export_overview(integer) from public, anon, authenticated;
grant execute on function public.m5_signup_report(integer) to authenticated;
grant execute on function public.m5_export_overview(integer) to authenticated;

commit;
