begin;

-- One reversible suspension per subscription. A deletion removes its restore state.
create table public.m5_subscription_suspensions (
  user_id uuid primary key references public.subscriptions(user_id) on delete cascade,
  previous_status text not null check (previous_status in ('active','trialing','cancelled','past_due')),
  plan text not null,
  billing_cycle text,
  started_at timestamptz not null,
  renews_at timestamptz,
  cancelled_at timestamptz
);
alter table public.m5_subscription_suspensions enable row level security;
revoke all on table public.m5_subscription_suspensions from public, anon, authenticated, service_role;

create function public.m5_moderate_subscription(p_actor uuid, p_user uuid, p_action text, p_reason text, p_permitted boolean default true)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor_email text;
  actor_role text;
  current_sub public.subscriptions%rowtype;
  saved public.m5_subscription_suspensions%rowtype;
begin
  if p_action is null or p_action not in ('suspend', 'reactivate') then return 'invalid'; end if;
  select coalesce(email,''), lower(btrim(raw_app_meta_data ->> 'role'))
    into actor_email, actor_role from auth.users where id = p_actor;
  if p_permitted is not true or coalesce(actor_role,'') <> 'admin' then
    if actor_role = 'support' then
      insert into public.audit_logs(admin_id,admin_email,admin_role,action,target_user_id,target_identifier,details)
      values(p_actor,actor_email,actor_role,'ADMIN_ACTION_DENIED',p_user,p_user::text,'Attempted subscription ' || p_action);
    end if;
    return 'denied';
  end if;
  if p_user is null or p_reason is null or char_length(btrim(p_reason)) not between 1 and 500
    or p_reason ~ '[[:cntrl:]]' then return 'invalid'; end if;

  select * into current_sub from public.subscriptions where user_id = p_user for update;
  if not found then return 'missing'; end if;
  if p_action = 'suspend' then
    if current_sub.status = 'suspended' then return 'already'; end if;
    insert into public.m5_subscription_suspensions
    values (p_user,current_sub.status,current_sub.plan,current_sub.billing_cycle,
      current_sub.started_at,current_sub.renews_at,current_sub.cancelled_at)
    on conflict (user_id) do update set
      previous_status = excluded.previous_status, plan = excluded.plan, billing_cycle = excluded.billing_cycle,
      started_at = excluded.started_at, renews_at = excluded.renews_at, cancelled_at = excluded.cancelled_at;
    update public.subscriptions set status = 'suspended' where user_id = p_user;
  else
    if current_sub.status <> 'suspended' then return 'conflict'; end if;
    select * into saved from public.m5_subscription_suspensions where user_id = p_user;
    if not found or saved.previous_status not in ('active','trialing','cancelled')
      or saved.plan not in ('sentinel','guardian','aegis')
      or saved.started_at > clock_timestamp() or saved.renews_at is null or saved.renews_at <= clock_timestamp()
      or row(saved.plan,saved.billing_cycle,saved.started_at,saved.renews_at,saved.cancelled_at)
        is distinct from row(current_sub.plan,current_sub.billing_cycle,current_sub.started_at,current_sub.renews_at,current_sub.cancelled_at)
    then return 'conflict'; end if;
    update public.subscriptions set status = saved.previous_status where user_id = p_user;
    delete from public.m5_subscription_suspensions where user_id = p_user;
  end if;

  insert into public.audit_logs(admin_id,admin_email,admin_role,action,target_user_id,target_identifier,details)
  values (p_actor,actor_email,'admin',case when p_action = 'suspend' then 'ACCOUNT_SUSPENDED'
    else 'ACCOUNT_REACTIVATED' end,p_user,p_user::text,btrim(p_reason));
  return 'updated';
end;
$$;
revoke all on function public.m5_moderate_subscription(uuid,uuid,text,text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.m5_moderate_subscription(uuid,uuid,text,text,boolean) to service_role;
commit;
