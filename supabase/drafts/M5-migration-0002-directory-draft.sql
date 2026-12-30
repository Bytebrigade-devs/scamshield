-- Draft. Requires the existing M2 profiles and subscriptions schema.
begin;

create or replace function public.m5_user_directory(
  p_search text,
  p_plan text,
  p_status text,
  p_page integer
)
returns table (
  id uuid,
  display_name text,
  email text,
  plan text,
  status text,
  joined_at timestamptz,
  renews_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from auth.users as caller
    where caller.id = auth.uid()
      and lower(btrim(caller.raw_app_meta_data ->> 'role')) in ('admin', 'support')
  ) then
    raise exception 'Verified staff role required' using errcode = '42501';
  end if;

  if p_page is null or p_page not between 1 and 9999
    or p_search is null or length(p_search) > 100 or p_search ~ '[[:cntrl:]]'
    or (p_plan is not null and p_plan not in ('sentinel', 'guardian', 'aegis', 'none'))
    or (p_status is not null and p_status not in (
      'active', 'trialing', 'cancelled', 'past_due', 'suspended', 'not_subscribed'
    )) then
    raise exception 'Invalid directory filters or page' using errcode = '22023';
  end if;

  return query
    select account.id, profile.display_name, account.email::text,
      subscription.plan, coalesce(subscription.status, 'not_subscribed'),
      account.created_at, subscription.renews_at
    from auth.users as account
    left join public.profiles as names on names.user_id = account.id
    left join public.subscriptions as subscription on subscription.user_id = account.id
    cross join lateral (
      select concat_ws(' ', nullif(names.first_name, ''), nullif(names.last_name, '')) as display_name
    ) as profile
    where (p_plan is null or coalesce(subscription.plan, 'none') = p_plan)
      and (p_status is null or coalesce(subscription.status, 'not_subscribed') = p_status)
      and (
        p_search = ''
        or strpos(lower(profile.display_name), lower(p_search)) > 0
        or strpos(lower(account.email), lower(p_search)) > 0
      )
    order by account.created_at desc nulls last, account.id desc
    limit 51 offset ((p_page - 1) * 50);
end;
$$;

revoke all on function public.m5_user_directory(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.m5_user_directory(text, text, text, integer) to authenticated;

commit;
