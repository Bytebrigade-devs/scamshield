# M3 password vault backend

## Security boundary

The browser derives an AES-256-GCM key from a separate vault passphrase with PBKDF2-SHA-256. The key is non-extractable and remains in browser memory. Every item uses a fresh 96-bit nonce and AES-GCM additional authenticated data containing both the authenticated account id and item id. A copied ciphertext cannot be moved between owners or item rows and still decrypt.

The server verifies the Supabase bearer token on every request, derives `owner_id` from that verified user, filters every item operation by that owner, and uses the user's JWT so database row-level security remains active. The client never supplies an authoritative owner id, and the server never receives the vault key or plaintext item fields.

One `vault_meta` row per account stores the salt, key version, and an encrypted verifier. Its unique owner key makes first-time setup a single-winner operation. The verifier detects an incorrect passphrase even when the vault contains no items; deleting every item does not erase the vault setup. A metadata row must exist before item rows can be written.

## Current access and project decisions

- The reviewer confirmed the development project reference is `gcqfwynvtjjokldpturf`; the `xegq…` reference is stale.
- No Developer invite or personal Supabase access is needed. Lahiru will apply the reviewed migration and report its hash.
- Confirmation-email delivery was verified to a non-owner address on 2 December 2026.
- Interim access is signed-in users with no plan check, pending M2's final confirmation. Any later plan gate must run in server routes.
- **Do not enter real credentials.** The migration is still a draft and has not been applied or verified. Wait for Lahiru's explicit go-ahead.

## Draft schema and enforcement

`supabase/drafts/m3-vault-items-draft.sql` is a rerunnable proposal, not an applied migration. It creates `vault_meta` and `vault_items`, enables owner-scoped RLS, cascades account deletion through metadata to encrypted items, and installs a database trigger with an owner-scoped transaction lock. The trigger caps a vault at 500 encrypted rows; the app reports the limit as a conflict. The number is a proposal for review and can be changed before staging.

`vault_items.owner_id` references the unique `vault_meta.owner_id`, so item inserts require an initialized vault. User metadata can be read and inserted only for its owner; item rows can be read, inserted, updated, and deleted only for their owner. There is no service-role client in the vault routes.

## Implemented flow

1. Sign in with the shared ScamShield account.
2. `GET /api/vault/meta` returns no metadata for a new account or the account's verifier settings.
3. First-time setup derives the key, encrypts a fixed verifier with owner-bound AAD, and attempts one metadata insert. A unique-key conflict tells a second tab to unlock instead.
4. Unlock derives the key and checks the verifier. Wrong passphrase errors are distinct from request/database errors. The client then loads and decrypts all item pages.
5. Add/edit encrypts using `owner_id + item_id` as AAD. CRUD routes verify the account and enforce owner filters plus RLS.
6. Locking clears the in-memory key and decrypted data after five minutes of inactivity, sign-out, or when the tab becomes hidden. Metadata persists when all items are deleted.

Activity remains content-free and in memory only. Secure notes, folders, and logins are encrypted together as item payloads. Health hints remain local and are not used for an M6 score.

## Review and validation gates

The route-level test exercises the real item POST handler with a verified test identity: a body-supplied `owner_id` is rejected, and a valid request inserts the authenticated owner id. After the requested checks pass, commit and push the reviewed changes to `feat/m3-password-vault`, then open a draft PR against `main`. Do not apply the SQL from this branch.
