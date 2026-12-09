begin;
alter table public.support_tickets
  drop constraint support_tickets_assigned_to_fkey,
  add constraint support_tickets_assigned_to_fkey
    foreign key (assigned_to) references auth.users(id) on delete set null;
commit;
