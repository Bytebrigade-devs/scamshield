-- Draft. Apply this migration independently of the historical m5-schema.sql draft.
begin;

-- Preserve actor attribution if an account is deleted. The actor is taken from
-- auth.uid() by each operation, never supplied as an argument by the caller.
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid,
  admin_email text not null,
  admin_role text not null check (admin_role in ('admin', 'support')),
  action text not null,
  target_user_id uuid,
  target_identifier text not null,
  details text not null,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at
  on public.audit_logs (created_at desc, id desc);

alter table public.audit_logs enable row level security;
revoke all on table public.audit_logs from public, anon, authenticated, service_role;

-- This operation exposes only the fields used in the log and CSV. It also
-- records exports in the same transaction that prepares the result.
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

  if actor_role is null or actor_role not in ('admin', 'support')
    or (p_export and actor_role <> 'admin') then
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
      and (p_from is null or entry.created_at >= (p_from::timestamp at time zone 'UTC'))
      and (p_to is null or entry.created_at < ((p_to + 1)::timestamp at time zone 'UTC'))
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

revoke all on function public.m5_read_audit_logs(text, text, text, date, date, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.m5_read_audit_logs(text, text, text, date, date, integer, boolean)
  to authenticated;

-- The caller can report only a verified support-role denial against an existing export.
create or replace function public.m5_record_export_denial(p_target text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_target is null or p_target not in ('Audit log', 'User directory', 'Overview') then
    raise exception 'Invalid export target' using errcode = '22023';
  end if;
  insert into public.audit_logs (admin_id, admin_email, admin_role, action, target_identifier, details)
    select account.id, coalesce(account.email, ''), 'support', 'ADMIN_ACTION_DENIED',
      p_target, 'Support role attempted an administrator-only CSV export.'
    from auth.users as account
    where account.id = auth.uid()
      and lower(btrim(account.raw_app_meta_data ->> 'role')) = 'support';
  if not found then
    raise exception 'Verified support role required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.m5_record_export_denial(text) from public, anon, authenticated;
grant execute on function public.m5_record_export_denial(text) to authenticated;

commit;
