-- ============================================================================
-- M1 Landing, Onboarding & Growth — schema migration 0001 (DRAFT)
-- ============================================================================
-- Requires auth.users (Supabase Auth). Review with the schema steward before applying.
-- Privacy guarantees:
--   * No raw questionnaire answers, passwords, messages, or full URLs are stored.
--   * `m1_funnel_events` holds aggregate-only counts without user_id, IP, or referral strings.
--   * User-owned tables enforce RLS (`auth.uid() = user_id / owner_user_id / referred_user_id`).

begin;

create table if not exists public.m1_onboarding_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  interest text not null check (interest in ('messages', 'passwords', 'both')),
  referral_code text check (referral_code is null or referral_code ~ '^[A-Za-z0-9_-]{3,32}$'),
  handoff_created_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.m1_referrals (
  code text primary key check (code ~ '^[A-Za-z0-9_-]{3,32}$'),
  owner_user_id uuid unique not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.m1_referral_attributions (
  referred_user_id uuid primary key references auth.users(id) on delete cascade,
  referral_code text not null references public.m1_referrals(code) on delete restrict,
  attributed_at timestamptz not null default now()
);

create index if not exists m1_referral_attributions_code_idx
  on public.m1_referral_attributions (referral_code, attributed_at desc);

create table if not exists public.m1_funnel_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null check (event_name in (
    'landing_view',
    'cta_click',
    'onboarding_started',
    'onboarding_step_completed',
    'onboarding_completed',
    'signup_handoff_clicked',
    'referral_link_copied',
    'referral_visit',
    'experiment_exposure'
  )),
  step smallint check (step is null or step in (1, 2, 3)),
  variant text check (variant is null or variant in ('A', 'B')),
  placement text check (placement is null or placement in ('header', 'hero', 'footer')),
  has_referral boolean not null default false,
  occurred_at timestamptz not null default now()
);

create index if not exists m1_funnel_events_occurred_idx
  on public.m1_funnel_events (occurred_at desc, event_name);

-- Row-level security & least-privilege grants
alter table public.m1_onboarding_preferences enable row level security;
alter table public.m1_referrals enable row level security;
alter table public.m1_referral_attributions enable row level security;
alter table public.m1_funnel_events enable row level security;

revoke all on public.m1_onboarding_preferences from anon, authenticated;
revoke all on public.m1_referrals from anon, authenticated;
revoke all on public.m1_referral_attributions from anon, authenticated;
revoke all on public.m1_funnel_events from anon, authenticated;

grant select, insert, update on public.m1_onboarding_preferences to authenticated;
grant select, insert on public.m1_referrals to authenticated;
grant select, insert on public.m1_referral_attributions to authenticated;

grant all on public.m1_onboarding_preferences to service_role;
grant all on public.m1_referrals to service_role;
grant all on public.m1_referral_attributions to service_role;
grant all on public.m1_funnel_events to service_role;

drop policy if exists "m1_preferences_own_select" on public.m1_onboarding_preferences;
drop policy if exists "m1_preferences_own_insert" on public.m1_onboarding_preferences;
drop policy if exists "m1_preferences_own_update" on public.m1_onboarding_preferences;
create policy "m1_preferences_own_select" on public.m1_onboarding_preferences
  for select to authenticated using (auth.uid() = user_id);
create policy "m1_preferences_own_insert" on public.m1_onboarding_preferences
  for insert to authenticated with check (auth.uid() = user_id);
create policy "m1_preferences_own_update" on public.m1_onboarding_preferences
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "m1_referrals_own_select" on public.m1_referrals;
drop policy if exists "m1_referrals_own_insert" on public.m1_referrals;
create policy "m1_referrals_own_select" on public.m1_referrals
  for select to authenticated using (auth.uid() = owner_user_id);
create policy "m1_referrals_own_insert" on public.m1_referrals
  for insert to authenticated with check (auth.uid() = owner_user_id);

drop policy if exists "m1_attributions_own_select" on public.m1_referral_attributions;
drop policy if exists "m1_attributions_own_insert" on public.m1_referral_attributions;
create policy "m1_attributions_own_select" on public.m1_referral_attributions
  for select to authenticated using (auth.uid() = referred_user_id);
create policy "m1_attributions_own_insert" on public.m1_referral_attributions
  for insert to authenticated with check (
    auth.uid() = referred_user_id
    and exists (
      select 1 from public.m1_referrals r
      where r.code = referral_code and r.owner_user_id <> auth.uid()
    )
  );

commit;
