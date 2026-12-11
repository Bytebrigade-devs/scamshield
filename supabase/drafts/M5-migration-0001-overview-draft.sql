-- Draft migration for the first overview metric. Requires the M2 subscriptions schema.
-- Run only in the approved Supabase environment after review.
begin;

create or replace function public.m5_active_subscription_mix()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Check the current server-managed role for direct RPC calls, too.
  if not exists (
    select 1
    from auth.users as account
    where account.id = auth.uid()
      and lower(btrim(account.raw_app_meta_data ->> 'role')) in ('admin', 'support')
  ) then
    raise exception 'Verified staff role required' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'sentinel', count(*) filter (where subscription.plan = 'sentinel'),
      'guardian', count(*) filter (where subscription.plan = 'guardian'),
      'aegis', count(*) filter (where subscription.plan = 'aegis')
    )
    from public.subscriptions as subscription
    where subscription.status = 'active'
      and subscription.billing_cycle is not null
      and subscription.started_at <= now()
      and subscription.renews_at > now()
  );
end;
$$;

revoke all on function public.m5_active_subscription_mix() from public, anon, authenticated;
grant execute on function public.m5_active_subscription_mix() to authenticated;

-- This counts account records available now, grouped only by the requested
-- rolling time window. It is not a conversion or signup-event report.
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
    where account.created_at >= now() - make_interval(hours => p_days * 24)
      and account.created_at <= now()
  );
end;
$$;
revoke all on function public.m5_signup_count(integer) from public, anon, authenticated;
grant execute on function public.m5_signup_count(integer) to authenticated;

commit;
