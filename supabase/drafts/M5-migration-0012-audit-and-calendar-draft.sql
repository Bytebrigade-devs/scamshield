-- Proposed admin-only audit and Colombo calendar boundaries. Replacements preserve existing RPC signatures and grants.
begin;

create or replace function public.m5_read_audit_logs(
  p_search text,
  p_role text,
  p_action text,
  p_from date,
  p_to date,
  p_page integer,
  p_export boolean
)
returns table (
  id uuid, created_at timestamptz, admin_email text, admin_role text,
  action text, target_identifier text, details text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text;
  actor_role text;
  exported_rows integer;
begin
  select account.email, lower(btrim(account.raw_app_meta_data ->> 'role'))
    into actor_email, actor_role
    from auth.users as account
    where account.id = actor_id;

  if actor_role is distinct from 'admin' then
    raise exception 'Verified role required' using errcode = '42501';
  end if;

  if p_export is null or p_page is null or p_page not between 1 and 9999
    or (p_export and p_page <> 1)
    or p_search is null or length(p_search) > 100 or p_search ~ '[[:cntrl:]]'
    or length(p_action) > 100 or p_action ~ '[[:cntrl:]]'
    or (p_role is not null and p_role not in ('admin', 'support'))
    or (p_from is not null and p_to is not null and p_from > p_to) then
    raise exception 'Invalid audit filters' using errcode = '22023';
  end if;

  return query
    select entry.id, entry.created_at, entry.admin_email, entry.admin_role,
           entry.action, entry.target_identifier, entry.details
    from public.audit_logs as entry
    where (p_role is null or entry.admin_role = p_role)
      and (p_action is null or entry.action = p_action)
      and (p_from is null or entry.created_at >= (p_from::timestamp at time zone 'Asia/Colombo'))
      and (p_to is null or entry.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Colombo'))
      and (p_search = '' or strpos(lower(entry.admin_email), lower(p_search)) > 0
           or strpos(lower(entry.action), lower(p_search)) > 0
           or strpos(lower(entry.target_identifier), lower(p_search)) > 0)
    order by entry.created_at desc, entry.id desc
    limit (case when p_export then 501 else 51 end)
    offset ((p_page - 1) * 50);

  if p_export then
    get diagnostics exported_rows = row_count;
    if exported_rows > 500 then
      raise exception 'Narrow the audit export filters' using errcode = '54000';
    end if;

    insert into public.audit_logs (
      admin_id, admin_email, admin_role, action, target_identifier, details
    ) values (
      actor_id, coalesce(actor_email, ''), actor_role,
      'CSV_METRICS_EXPORT', 'Audit log', 'Prepared ' || exported_rows || ' audit rows for CSV export.'
    );
  end if;
end;
$$;

create or replace function public.m5_signup_count(p_days integer)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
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

  return (
    select count(*) from auth.users as account
    where account.created_at >= ((date_trunc('day', now() at time zone 'Asia/Colombo') - make_interval(days => p_days - 1)) at time zone 'Asia/Colombo')
      and account.created_at <= now()
      and coalesce(lower(btrim(account.raw_app_meta_data ->> 'role')), '') not in ('admin', 'support')
  );
end;
$$;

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
  range_start := (date_trunc('day', now() at time zone 'Asia/Colombo') - make_interval(days => p_days - 1)) at time zone 'Asia/Colombo';
  bucket_count := (p_days + 4) / 5;

  return (
    with registrations as (
      select least(bucket_count - 1,
        floor(extract(epoch from (account.created_at - range_start)) / 432000)::integer
      ) as bucket, coalesce(subscription.status, 'not_subscribed') as status
      from auth.users as account
      left join public.subscriptions as subscription on subscription.user_id = account.id
      where account.created_at >= range_start and account.created_at <= now()
        and coalesce(lower(btrim(account.raw_app_meta_data ->> 'role')), '') not in ('admin', 'support')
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

create or replace function public.m5_product_metrics(p_days integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  since timestamptz;
  billing jsonb;
  checker jsonb;
begin
  if not exists(select 1 from auth.users where id = auth.uid()
    and lower(btrim(raw_app_meta_data ->> 'role')) in ('admin','support'))
  then raise exception 'Verified staff role required' using errcode = '42501'; end if;
  if p_days is null or p_days not in (7,30,90)
  then raise exception 'Invalid reporting window' using errcode = '22023'; end if;
  since := (date_trunc('day', now() at time zone 'Asia/Colombo') - make_interval(days => p_days - 1)) at time zone 'Asia/Colombo';
  if to_regclass('public.subscription_payments') is not null then
    select jsonb_build_object('count',count(*),'totalLkr',coalesce(sum(amount_lkr),0))
    into billing from public.subscription_payments
    where simulated and currency = 'LKR' and status = 'succeeded' and created_at between since and now();
  end if;
  if to_regclass('public.scam_checks') is not null then
    select jsonb_build_object('count',coalesce(sum(n),0),'groups',coalesce(jsonb_agg(
      jsonb_build_object('category',category_id,'analysisStatus',analysis_status,'count',n)
      order by category_id,analysis_status),'[]'::jsonb))
    into checker from (
      select category_id,analysis_status,count(*) as n from public.scam_checks
      where created_at between since and now() group by category_id,analysis_status
    ) as groups;
  end if;
  return jsonb_build_object('billing',billing,'checker',checker,'days',p_days,'asOf',now());
end;
$$;

commit;
