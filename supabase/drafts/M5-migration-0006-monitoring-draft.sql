-- Draft. Apply after the audit and support migrations.
begin;

create or replace function public.m5_operations_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  day_start timestamptz := date_trunc('day', now(), 'Asia/Colombo');
begin
  if not exists (
    select 1 from auth.users as actor where actor.id = auth.uid()
      and lower(btrim(actor.raw_app_meta_data ->> 'role')) in ('admin', 'support')
  ) then
    raise exception 'Verified staff role required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'openSupportRequests', (
      select count(*) from public.support_tickets where status in ('Open', 'In Progress')
    ),
    'auditEventsToday', (
      select count(*) from public.audit_logs where created_at >= day_start and created_at <= now()
    ),
    'asOf', now()
  );
end;
$$;

revoke all on function public.m5_operations_summary() from public, anon, authenticated;
grant execute on function public.m5_operations_summary() to authenticated;

commit;
