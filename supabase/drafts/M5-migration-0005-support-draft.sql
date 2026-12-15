-- Draft. Apply after m5-audit-migration.sql. Uses the ticket fields in m5-schema.sql.
-- Intake, replies and notes access require separate approved contracts.
begin;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number text unique not null,
  user_id uuid references auth.users(id) on delete cascade,
  user_email text not null,
  subject text not null,
  category text not null check (category in ('Billing', 'Scam Feedback', 'Vault Access', 'General')),
  status text not null default 'Open' check (status in ('Open', 'In Progress', 'Resolved')),
  priority text not null default 'Medium' check (priority in ('High', 'Medium', 'Low')),
  internal_notes text,
  assigned_to uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_m5_support_tickets_created
  on public.support_tickets (created_at desc, id desc);
alter table public.support_tickets enable row level security;
revoke all on table public.support_tickets from public, anon, authenticated, service_role;

create or replace function public.m5_list_support_tickets(p_status text, p_page integer, p_search text default '', p_category text default null, p_priority text default null)
returns table (
  id uuid, ticket_number text, user_email text, subject text, category text,
  status text, priority text, created_at timestamptz, updated_at timestamptz
)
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

  if p_page is null or p_page not between 1 and 9999
    or (p_status is not null and p_status not in ('Open', 'In Progress', 'Resolved'))
    or p_search is null or length(p_search) > 100 or p_search ~ '[[:cntrl:]]'
    or (p_category is not null and p_category not in ('Billing', 'Scam Feedback', 'Vault Access', 'General'))
    or (p_priority is not null and p_priority not in ('High', 'Medium', 'Low')) then
    raise exception 'Invalid support filters' using errcode = '22023';
  end if;

  return query
    select ticket.id, ticket.ticket_number, ticket.user_email, ticket.subject, ticket.category,
      ticket.status, ticket.priority, ticket.created_at, ticket.updated_at
    from public.support_tickets as ticket
    where (p_status is null or ticket.status = p_status)
      and (p_category is null or ticket.category = p_category)
      and (p_priority is null or ticket.priority = p_priority)
      and (p_search = '' or strpos(lower(ticket.subject), lower(p_search)) > 0
        or strpos(lower(ticket.user_email), lower(p_search)) > 0
        or strpos(lower(ticket.ticket_number), lower(p_search)) > 0)
    order by ticket.created_at desc, ticket.id desc
    limit 51 offset ((p_page - 1) * 50);
end;
$$;

create or replace function public.m5_resolve_support_ticket(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text;
  actor_role text;
  ticket public.support_tickets%rowtype;
begin
  select coalesce(account.email, ''), lower(btrim(account.raw_app_meta_data ->> 'role'))
    into actor_email, actor_role
    from auth.users as account where account.id = actor_id;
  if actor_role is null or actor_role not in ('admin', 'support') then
    raise exception 'Verified staff role required' using errcode = '42501';
  end if;

  select * into ticket from public.support_tickets where id = p_id for update;
  if not found then return false; end if;
  if ticket.status = 'Resolved' then return true; end if;

  update public.support_tickets set status = 'Resolved', updated_at = now() where id = ticket.id;
  insert into public.audit_logs (
    admin_id, admin_email, admin_role, action, target_user_id, target_identifier, details
  ) values (actor_id, actor_email, actor_role, 'TICKET_RESOLVED',
    ticket.user_id, ticket.ticket_number, 'Marked resolved by staff.');
  return true;
end;
$$;

revoke all on function public.m5_list_support_tickets(text, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.m5_resolve_support_ticket(uuid) from public, anon, authenticated;
grant execute on function public.m5_list_support_tickets(text, integer, text, text, text) to authenticated;
grant execute on function public.m5_resolve_support_ticket(uuid) to authenticated;

commit;
