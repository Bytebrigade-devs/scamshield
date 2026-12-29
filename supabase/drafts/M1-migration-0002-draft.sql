-- M1 migration 0002 (DRAFT). Apply after M1-migration-0001-draft.sql, with schema-steward review.
-- Fixes referral attribution and referrer account deletion, adds a referrer's signup count and
-- caps anonymous event writes.
begin;

-- 0001's policy looked the code up under the new user's RLS, which hides other users' codes,
-- so every attribution was refused. This function answers yes/no without exposing the owner.
create or replace function public.m1_referral_code_usable(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.m1_referrals r
    where r.code = p_code and r.owner_user_id <> auth.uid()
  );
$$;

drop policy if exists "m1_attributions_own_insert" on public.m1_referral_attributions;
create policy "m1_attributions_own_insert" on public.m1_referral_attributions
  for insert to authenticated with check (
    auth.uid() = referred_user_id
    and public.m1_referral_code_usable(referral_code)
  );

-- "on delete restrict" blocked deleting any account whose code had been used.
alter table public.m1_referral_attributions
  drop constraint if exists m1_referral_attributions_referral_code_fkey;
alter table public.m1_referral_attributions
  add constraint m1_referral_attributions_referral_code_fkey
  foreign key (referral_code) references public.m1_referrals(code) on delete cascade;

-- A referrer sees only a number, never who signed up.
create or replace function public.m1_my_referral_signups()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)
  from public.m1_referral_attributions a
  join public.m1_referrals r on r.code = a.referral_code
  where r.owner_user_id = auth.uid();
$$;

-- Shared cap across all server instances: false once 600 events arrived in the last minute.
create or replace function public.m1_record_event(
  p_name text, p_step smallint, p_variant text, p_placement text, p_has_referral boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('m1_funnel_events', 0));
  if (select count(*) from public.m1_funnel_events
      where occurred_at > clock_timestamp() - interval '1 minute') >= 600 then
    return false;
  end if;
  insert into public.m1_funnel_events
    (event_name, step, variant, placement, has_referral, occurred_at)
  values (p_name, p_step, p_variant, p_placement, p_has_referral, clock_timestamp());
  return true;
end;
$$;

revoke all on function public.m1_referral_code_usable(text) from public, anon, authenticated;
revoke all on function public.m1_my_referral_signups() from public, anon, authenticated;
revoke all on function public.m1_record_event(text, smallint, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.m1_referral_code_usable(text) to authenticated;
grant execute on function public.m1_my_referral_signups() to authenticated;
grant execute on function public.m1_record_event(text, smallint, text, text, boolean)
  to service_role;

commit;
