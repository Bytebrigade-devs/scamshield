# M3 password vault backend foundation

## Security boundary

The browser encrypts the complete saved item payload before it is sent to Supabase. The current draft stores an opaque item id, owner id, ciphertext, nonce, vault salt, key derivation settings, and timestamps. Item kind, titles, usernames, passwords, notes, folder names, and activity descriptions stay inside the encrypted payload. Activity is not saved to the database yet. Do not log payloads or encryption material.

The encryption key must be derived from a separate vault passphrase, never from the account password or Supabase session token. Use Web Crypto PBKDF2-SHA-256 with a random per-vault salt and AES-256-GCM with a fresh 96-bit nonce for every encryption. Keep derived keys only in memory, clear them on lock, and provide recovery/reset messaging before users create real vault data. A lost passphrase cannot be recovered by the server.

## Delivery sequence

1. Agree the M2 session interface and Supabase project with the shared-app owner. The server must derive `owner_id` from the verified session; never accept it from a request body.
2. Apply the reviewed `vault_items` migration with row-level security and owner-only select/insert/update/delete policies.
3. Add server handlers that validate inputs, enforce item ownership through RLS, and persist ciphertext only. Never use a service-role key in browser code.
4. Add client encryption/unlock and connect the vault provider to the handlers. Remove demo records from any authenticated path and show a clear setup state until the user creates a vault passphrase.
5. Review account deletion, key rotation, backup/recovery, and session/lock behavior before enabling real credentials.

## Proposed storage row

Current draft `vault_items`: `id uuid primary key`, `owner_id uuid references auth.users(id) on delete cascade`, `ciphertext text`, `nonce text`, `vault_salt text`, `kdf text`, `kdf_iterations integer`, `key_version smallint`, `created_at timestamptz`, and `updated_at timestamptz`. RLS is enabled in the draft, with owner-only authenticated-user policies. The draft is not applied. Empty-vault setup metadata and activity records are not persisted separately yet.

The working branch now includes browser encryption, vault setup/unlock, authenticated Next.js CRUD routes, explicit API-to-database mapping, and a paged Supabase API client. UI seed accounts and sample scores have been removed. The code still cannot persist live records until the draft migration is reviewed and applied to the confirmed development project. The project reference conflict, Developer invite, confirmation-email delivery, and sign-in versus paid-entitlement decision remain open. Do not enter real credentials or apply the draft SQL before those gates are cleared.
