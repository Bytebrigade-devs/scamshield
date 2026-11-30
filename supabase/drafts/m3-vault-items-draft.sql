-- M3 password vault storage proposal. DRAFT ONLY: review before applying.
-- Sensitive fields stay encrypted by the browser before reaching this table.
begin;

create table if not exists public.vault_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  ciphertext text not null check (length(ciphertext) between 1 and 1000000),
  nonce text not null check (length(nonce) = 16), -- base64 encoding of a 96-bit GCM nonce
  vault_salt text not null check (length(vault_salt) = 24), -- base64 encoding of a 128-bit PBKDF2 salt
  kdf text not null check (kdf = 'PBKDF2-SHA-256'),
  kdf_iterations integer not null check (kdf_iterations >= 600000 and kdf_iterations <= 2000000),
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

revoke all on public.vault_items from anon;
grant select, insert, update, delete on public.vault_items to authenticated;
commit;
