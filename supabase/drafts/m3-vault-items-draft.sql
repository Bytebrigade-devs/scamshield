-- M3 password vault schema proposal. DRAFT ONLY: review before applying.
-- Ciphertext is created in the browser; no plaintext vault fields are stored.
begin;

create table if not exists public.vault_meta (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  vault_salt text not null check (length(vault_salt) = 24),
  verifier text not null check (length(verifier) between 24 and 1024),
  verifier_nonce text not null check (length(verifier_nonce) = 16),
  key_version smallint not null check (key_version = 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.vault_meta enable row level security;

drop policy if exists vault_meta_read_own on public.vault_meta;
create policy vault_meta_read_own on public.vault_meta
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists vault_meta_create_own on public.vault_meta;
create policy vault_meta_create_own on public.vault_meta
  for insert to authenticated with check (owner_id = (select auth.uid()));

revoke all on public.vault_meta from public, anon, authenticated;
grant select, insert on public.vault_meta to authenticated;

create table if not exists public.vault_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.vault_meta(owner_id) on delete cascade,
  ciphertext text not null check (length(ciphertext) between 1 and 1000000),
  nonce text not null check (length(nonce) = 16), -- base64 encoding of a 96-bit GCM nonce
  vault_salt text not null check (length(vault_salt) = 24), -- base64 encoding of a 128-bit PBKDF2 salt
  kdf text not null check (kdf = 'PBKDF2-SHA-256'),
  kdf_iterations integer not null check (kdf_iterations = 600000),
  key_version smallint not null check (key_version = 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vault_items_owner_updated_idx
  on public.vault_items (owner_id, updated_at desc);

alter table public.vault_items enable row level security;

drop policy if exists vault_items_read_own on public.vault_items;
create policy vault_items_read_own on public.vault_items
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists vault_items_create_own on public.vault_items;
create policy vault_items_create_own on public.vault_items
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists vault_items_update_own on public.vault_items;
create policy vault_items_update_own on public.vault_items
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists vault_items_delete_own on public.vault_items;
create policy vault_items_delete_own on public.vault_items
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on public.vault_items from public, anon, authenticated;
grant select, insert, update, delete on public.vault_items to authenticated;

-- An owner-scoped transaction lock serializes inserts so simultaneous requests
-- cannot bypass the 500-item cap. The owner is rechecked by row-level security.
create or replace function public.enforce_vault_item_limit()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  owner_item_count bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 0));
  perform 1 from public.vault_meta where owner_id = new.owner_id;
  if not found then
    raise exception 'vault metadata is required before saving items' using errcode = '23503';
  end if;

  select count(*) into owner_item_count
    from public.vault_items where owner_id = new.owner_id;
  if owner_item_count >= 500 then
    raise exception 'vault item limit reached'
      using errcode = 'P0001', detail = 'VAULT_ITEM_LIMIT';
  end if;
  return new;
end;
$$;

drop trigger if exists vault_items_enforce_owner_limit on public.vault_items;
create trigger vault_items_enforce_owner_limit
  before insert on public.vault_items
  for each row execute function public.enforce_vault_item_limit();

revoke all on function public.enforce_vault_item_limit() from public, anon, authenticated;

commit;
