-- M6 score history (DRAFT). Needs schema-steward and team review before applying.
-- One row per user, day and rule version. Source data is not copied here.
begin;

create table if not exists public.m6_score_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  score_date date not null,
  score smallint not null check (score between 0 and 100),
  complete boolean not null,
  policy_version text not null check (length(policy_version) between 1 and 80),
  recorded_at timestamptz not null default now(),
  primary key (user_id, score_date, policy_version)
);

alter table public.m6_score_history enable row level security;
revoke all on table public.m6_score_history from public, anon, authenticated, service_role;
-- Users read their own rows. Only the server can write, so scores cannot be forged.
grant select on table public.m6_score_history to authenticated;
drop policy if exists "m6_history_own_select" on public.m6_score_history;
create policy "m6_history_own_select" on public.m6_score_history
  for select to authenticated using (auth.uid() = user_id);

-- Keeps the latest score of the day and drops this user's rows older than 90 days.
create or replace function public.m6_record_score(
  p_user_id uuid, p_score smallint, p_complete boolean, p_policy text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  insert into public.m6_score_history (user_id, score_date, score, complete, policy_version)
  values (p_user_id, today, p_score, p_complete, p_policy)
  on conflict (user_id, score_date, policy_version)
  do update set score = excluded.score, complete = excluded.complete, recorded_at = now();
  delete from public.m6_score_history where user_id = p_user_id and score_date < today - 90;
end;
$$;

-- For users who never return. Not scheduled by this migration.
create or replace function public.m6_purge_score_history()
returns bigint
language sql
security definer
set search_path = ''
as $$
  with removed as (
    delete from public.m6_score_history
    where score_date < (now() at time zone 'utc')::date - 90
    returning 1
  )
  select count(*) from removed;
$$;

revoke all on function public.m6_record_score(uuid, smallint, boolean, text)
  from public, anon, authenticated;
revoke all on function public.m6_purge_score_history() from public, anon, authenticated;
grant execute on function public.m6_record_score(uuid, smallint, boolean, text) to service_role;
grant execute on function public.m6_purge_score_history() to service_role;

commit;
