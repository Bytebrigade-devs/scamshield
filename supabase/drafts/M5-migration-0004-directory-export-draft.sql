-- Draft. Apply after the directory and audit migrations.
begin;

create or replace function public.m5_export_user_directory(p_search text, p_plan text, p_status text)
returns table (
  id uuid, display_name text, email text, plan text, status text,
  joined_at timestamptz, renews_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text;
  exported_rows integer;
begin
  select coalesce(account.email, '') into actor_email
    from auth.users as account
    where account.id = actor_id and lower(btrim(account.raw_app_meta_data ->> 'role')) = 'admin';
  if not found then
    raise exception 'Verified administrator required' using errcode = '42501';
  end if;

  -- A single statement gives all directory pages one snapshot. Each page
  -- supplies one look-ahead row, which belongs to the following page.
  return query
    select entry.id, entry.display_name, entry.email, entry.plan, entry.status, entry.joined_at, entry.renews_at
    from generate_series(1, 11) as page(number)
    cross join lateral (
      select d.id, d.display_name, d.email, d.plan, d.status, d.joined_at, d.renews_at
      from public.m5_user_directory(p_search, p_plan, p_status, page.number) as d
      order by d.joined_at desc nulls last, d.id desc
      limit 50
    ) as entry
    order by entry.joined_at desc nulls last, entry.id desc
    limit 501;

  get diagnostics exported_rows = row_count;
  if exported_rows > 500 then
    raise exception 'Narrow the user directory export filters' using errcode = '54000';
  end if;

  insert into public.audit_logs (admin_id, admin_email, admin_role, action, target_identifier, details)
    values (actor_id, actor_email, 'admin', 'CSV_METRICS_EXPORT',
      'User directory', 'Prepared ' || exported_rows || ' user directory rows for CSV export.');
end;
$$;
revoke all on function public.m5_export_user_directory(text, text, text) from public, anon, authenticated;
grant execute on function public.m5_export_user_directory(text, text, text) to authenticated;

commit;
