# M3 password vault backend foundation

## Security boundary

The browser encrypts the complete item payload before it is sent to Supabase. The database stores only an opaque item id, owner id, item kind, encrypted payload, nonce, key version, and timestamps. Titles, usernames, passwords, notes, folder names, and activity descriptions stay inside the encrypted payload. Do not log payloads or encryption material.

The encryption key must be derived from a separate vault passphrase, never from the account password or Supabase session token. Use Web Crypto PBKDF2-SHA-256 with a random per-vault salt and AES-256-GCM with a fresh 96-bit nonce for every encryption. Keep derived keys only in memory, clear them on lock, and provide recovery/reset messaging before users create real vault data. A lost passphrase cannot be recovered by the server.

## Delivery sequence

1. Agree the M2 session interface and Supabase project with the shared-app owner. The server must derive `owner_id` from the verified session; never accept it from a request body.
2. Apply the reviewed `vault_items` migration with row-level security and owner-only select/insert/update/delete policies.
3. Add server handlers that validate inputs, enforce item ownership through RLS, and persist ciphertext only. Never use a service-role key in browser code.
4. Add client encryption/unlock and connect the vault provider to the handlers. Remove demo records from any authenticated path and show a clear setup state until the user creates a vault passphrase.
5. Review account deletion, key rotation, backup/recovery, and session/lock behavior before enabling real credentials.

## Proposed storage row

`vault_items`: `id uuid primary key`, `owner_id uuid references auth.users(id) on delete cascade`, `item_kind text check (item_kind in ('login','note','folder','activity'))`, `ciphertext text`, `nonce text`, `key_version smallint`, `created_at timestamptz`, `updated_at timestamptz`. RLS is enabled. Authenticated users can access rows only where `owner_id = auth.uid()`. No plaintext metadata is stored.

The initial code foundation now includes `src/features/vault/crypto.ts` and `supabase/drafts/m3-vault-items-draft.sql`. The SQL is a proposal for review, not an applied migration or an assertion that the shared Supabase project is available. The existing UI remains a demo until M2 authentication and project access are connected. In particular, do not enter real credentials: the current UI does not yet create, store, unlock, or clear this encryption key, and does not call Supabase.
