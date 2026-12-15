begin;
create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_type text not null check (author_type in ('customer','staff')),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index m5_support_messages_thread_idx on public.support_messages(ticket_id, created_at, id);
create index m5_support_tickets_owner_idx on public.support_tickets(user_id, created_at desc, id desc);
alter table public.support_messages enable row level security;
revoke all on table public.support_messages from public, anon, authenticated, service_role;

create function public.m5_my_tickets(p_page integer)
returns table (id uuid, ticket_number text, subject text, status text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select t.id,t.ticket_number,t.subject,t.status,t.created_at from public.support_tickets t
  where t.user_id = auth.uid() and p_page between 1 and 9999
  order by t.created_at desc,t.id desc
  limit 51 offset ((greatest(1,least(9999,p_page))-1)*50)
$$;

create function public.m5_open_ticket(p_subject text,p_category text,p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  email_address text;
  ticket uuid := gen_random_uuid();
begin
  select coalesce(email,'') into email_address from auth.users where id = actor;
  if not found then raise exception 'Sign-in required' using errcode = '42501'; end if;
  if p_subject is null or char_length(btrim(p_subject)) not between 1 and 160
    or p_subject ~ '[[:cntrl:]]' or p_category is null
    or p_category not in ('Billing','Scam Feedback','Vault Access','General')
    or p_body is null or char_length(btrim(p_body)) not between 1 and 4000
  then raise exception 'Invalid ticket' using errcode = '22023'; end if;

  insert into public.support_tickets(id,ticket_number,user_id,user_email,subject,category)
  values(ticket,'SUP-' || ticket::text,actor,email_address,btrim(p_subject),p_category);
  insert into public.support_messages(ticket_id,author_id,author_type,body)
  values(ticket,actor,'customer',btrim(p_body));
  return ticket;
end;
$$;

create function public.m5_support_thread(p_ticket uuid,p_staff boolean,p_page integer)
returns table (id uuid,author_type text,body text,created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists(select 1 from public.support_tickets t where t.id = p_ticket and
    (case when p_staff then exists(select 1 from auth.users a where a.id = auth.uid()
      and lower(btrim(a.raw_app_meta_data ->> 'role')) in ('admin','support'))
     else t.user_id = auth.uid() end))
  then raise exception 'Ticket unavailable' using errcode = '42501'; end if;
  return query select m.id,m.author_type,m.body,m.created_at from public.support_messages m
  where m.ticket_id = p_ticket and p_page between 1 and 9999
  order by m.created_at,m.id limit 51 offset ((greatest(1,least(9999,p_page))-1)*50);
end;
$$;

create function public.m5_reply_ticket(p_ticket uuid,p_staff boolean,p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actor_email text;
  actor_role text;
  ticket public.support_tickets%rowtype;
  message_id uuid;
begin
  select coalesce(email,''),lower(btrim(raw_app_meta_data ->> 'role'))
    into actor_email,actor_role from auth.users where id = actor;
  if not found or p_staff is null or (p_staff and coalesce(actor_role,'') not in ('admin','support'))
  then raise exception 'Access denied' using errcode = '42501'; end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 4000
  then raise exception 'Invalid message' using errcode = '22023'; end if;
  select * into ticket from public.support_tickets where id = p_ticket
    and (p_staff or user_id = actor) for update;
  if not found then raise exception 'Ticket unavailable' using errcode = '42501'; end if;
  if ticket.status = 'Resolved' then raise exception 'Ticket is resolved' using errcode = '55000'; end if;

  insert into public.support_messages(ticket_id,author_id,author_type,body)
  values(p_ticket,actor,case when p_staff then 'staff' else 'customer' end,btrim(p_body))
  returning id into message_id;
  update public.support_tickets set updated_at = now(),
    status = case when p_staff then 'In Progress' else status end where id = p_ticket;
  if p_staff then
    insert into public.audit_logs(admin_id,admin_email,admin_role,action,target_user_id,target_identifier,details)
    values(actor,actor_email,actor_role,'TICKET_REPLIED',ticket.user_id,ticket.ticket_number,'Posted an in-app reply.');
  end if;
  return message_id;
end;
$$;

revoke all on function public.m5_my_tickets(integer), public.m5_open_ticket(text,text,text),
  public.m5_support_thread(uuid,boolean,integer), public.m5_reply_ticket(uuid,boolean,text)
  from public, anon, authenticated, service_role;
grant execute on function public.m5_my_tickets(integer), public.m5_open_ticket(text,text,text),
  public.m5_support_thread(uuid,boolean,integer), public.m5_reply_ticket(uuid,boolean,text)
  to authenticated;
commit;
