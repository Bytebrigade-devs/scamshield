-- Proposed recovery for one approved account. This migration changes no subscription rows.
begin;
create function public.m5_recover_expired_suspension(p_actor uuid, p_user uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor_email text;
  existing public.subscriptions%rowtype;
begin
  if p_actor is null or p_user is null or p_reason is null
    or char_length(btrim(p_reason)) not between 1 and 500 or p_reason ~ '[[:cntrl:]]'
  then raise exception 'A steward-approved actor, target and reason are required'; end if;

  select coalesce(email, '') into actor_email from auth.users
    where id = p_actor and lower(btrim(raw_app_meta_data ->> 'role')) = 'admin';
  if not found then raise exception 'The attributed actor must be an approved administrator'; end if;

  select * into existing from public.subscriptions where user_id = p_user for update;
  if not found or existing.status <> 'suspended' or existing.renews_at is null
    or existing.renews_at > clock_timestamp()
  then raise exception 'Target must have a suspended subscription with a recorded expiry that has passed'; end if;

  -- M2 checkout allows an expired cancelled subscription to buy a new plan.
  -- Entitlement still rejects it because renews_at is unchanged.
  update public.subscriptions set status = 'cancelled',
    cancelled_at = coalesce(existing.cancelled_at, clock_timestamp()) where user_id = p_user;
  delete from public.m5_subscription_suspensions where user_id = p_user;
  insert into public.audit_logs(admin_id,admin_email,admin_role,action,target_user_id,target_identifier,details)
  values(p_actor,actor_email,'admin','EXPIRED_SUSPENSION_RECOVERED',p_user,p_user::text,btrim(p_reason));
end;
$$;
-- Owner only. Do not grant access to PostgREST roles or expose an HTTP route.
revoke all on function public.m5_recover_expired_suspension(uuid,uuid,text)
  from public, anon, authenticated, service_role;
commit;
