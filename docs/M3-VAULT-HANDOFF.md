# Password vault handoff

> **Do not enter real credentials.** The SQL migration is still a draft. Wait until Lahiru confirms it has been applied and verified before entering any real password or note.

## Current branch work

The `feat/m3-password-vault` branch removes the seeded vault content and implements browser-only encryption, sign-in protected CRUD, owner and item id binding through AES-GCM additional authenticated data, one metadata row per vault, passphrase verification, 500-item database cap, and lock-on-tab-hide. A route-level test checks that a request cannot choose its own `owner_id`.

## Environment decisions reported by the reviewer

- Development Supabase ref: `gcqfwynvtjjokldpturf`. The `xegq…` ref is stale.
- No Developer invite or personal Supabase access is needed; Lahiru applies the reviewed SQL.
- Confirmation-email delivery to a non-owner address was verified on 2 December 2026.
- Interim access is recommended for signed-in users without a plan check, pending M2's confirmation. Any later entitlement gate must be enforced in the server routes.

## Database status

`supabase/drafts/m3-vault-items-draft.sql` creates `vault_meta` and `vault_items` with owner-only row-level security and an insert trigger for the 500-row cap. It is a draft and has not been applied. Draft SQL SHA-256: `7552c55bcc47665c603c9352c1c33c554ae8739ea86d6c5158bdf69e0c6446a5`. Send this hash to Lahiru for staging; do not apply it from this branch.

The client holds the derived key only in memory. The server receives encrypted payloads and a verified session token, never the key or plaintext vault fields. Wrong-passphrase errors are distinct from service/database errors. Deleting every saved item leaves the metadata row in place, so the vault remains locked and unlockable.
