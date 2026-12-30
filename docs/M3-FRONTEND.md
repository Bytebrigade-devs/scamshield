# Module 3 password vault frontend

Implementation for `feat/m3-password-vault`, based on ScamShield-Module-3-All-Frames.pdf (30 frames), the M3 sections of the interim report, and the supplied theme v1.2. No reference PDF is committed to the repository.

## Run

Use validated Node 24.19.0 (pinned in `.nvmrc`) and pnpm 11.25.0. The declared engine minimum is Node 22.13.0; other allowed versions are not all individually verified. Run `pnpm install`, then `pnpm dev`. Open `http://127.0.0.1:3000/vault`. No keys or database setup required.

## Frame coverage

| PDF frame | Route / interaction |
|---|---|
| 01 All items | `/vault`: saved-item counts, search, folder/health filters, sort, pagination, selection |
| 02 Login details | `/vault/login/:id` for a saved login |
| 03 Add login | `/vault/new` |
| 04 Password generator | `/vault/generator`, Generate password |
| 05 Password health | `/vault/health` |
| 06 Secure notes | `/vault/notes`, masked by default |
| 07 Folders / bulk actions | `/vault/folders`; select rows to reveal action bar |
| 08 Activity history | `/vault/activity`; category and period filters |
| 09 Locked vault | Lock vault action, `/vault/locked` |
| 10 Edit login | `/vault/login/google/edit` |
| 11 Password revealed | Show password in login details |
| 12 Generated password in form | Generate password in form, or generator's Use in login |
| 13 Mobile vault | `/vault` at a narrow viewport; list cards and bottom navigation |
| 14 Mobile details | Login details at a narrow viewport |
| 15 Mobile add login | Add form at a narrow viewport |
| 16 Mobile health | Health page at a narrow viewport |
| 17 Empty/loading/error/validation | `/vault/states`; real access/loading/error, empty and form-validation states |
| 18 Secure note revealed | Reveal note in `/vault/notes` |
| 19 Delete login | Delete login in details |
| 20 Delete selected | Select rows, Delete selected |
| 21 Create folder | New folder in `/vault/folders` |
| 22 Move items | Select rows, Move to folder; also available in details |
| 23 Manage folder | Rename / delete under a folder tile |
| 24 Delete folder | Manage folder, Delete folder; contents move to Unfiled |
| 25 Edit note | Edit note action |
| 26 Delete note | Delete note action |
| 27 Password copied | Successful password copy displays acknowledgement |
| 28 Generated password copied | Successful generator copy displays acknowledgement |
| 29 Login saved | Successful add/edit displays acknowledgement then opens details |
| 30 New secure note | New note action |

Routes in the other modules are not created here. Overview and scam-checker navigation explain their pending integration rather than sending visitors to nonexistent pages.

## Functional requirement traceability

These IDs refer to the interim report's Module 3 FR01–FR08. A working demo interaction is not completion of its production security requirement.

| Requirement | Route / interaction | Implemented and deferred work |
| --- | --- | --- |
| FR01 — login CRUD, validation and delete confirmation | `/vault`, `/vault/new`, `/vault/login/:id`, `/vault/login/:id/edit` | Form validation and confirmation are implemented; item payloads are encrypted in the browser and sent through authenticated CRUD routes. Live persistence waits for the approved migration and project access. |
| FR02 — search/filter and interface states | `/vault` filters; `/vault/states` | Search/filter and empty/validation states work. The access screen reports real sign-in, setup, locked and backend-unavailable states. |
| FR03 — masked-by-default reveal/hide/copy after access checks | Login details and secure-note reveal/copy actions | Items are shown only after sign-in and vault-passphrase unlock. Clipboard permission handling is implemented; the shared auth and database setup still need team approval and live verification. |
| FR04 — folders and bulk actions | `/vault/folders`, selected rows in `/vault` | Create/rename/delete folders and bulk move/delete update encrypted records; multi-item actions use separate requests and are not transactionally atomic. |
| FR05 — password generation with secure randomness | `/vault/generator`, generator in add/edit form | Web Crypto rejection sampling and unbiased shuffle implemented; selected character groups are guaranteed. |
| FR06 — strength, exact reuse and bundled top-10,000 list | `/vault/health`, list badges and form estimate | Local length and exact-reuse hints are implemented. A score, breached-password check, full common list and production estimator remain outstanding. |
| FR07 — encrypted secure notes and content-free activity | `/vault/notes`, `/vault/activity` | Secure notes are encrypted with the other vault records. Activity contains action names and times only, stays in memory, and clears when the vault locks. |
| FR08 — count summaries to M6 and entry counts to M5 | Health/count displays in `/vault` and `/vault/health` | Displays are local only; no M5/M6 service contract or publishing implemented. Future summaries contain counts, never passwords, note contents or keys. |

## Integration decision still required before merge

Integration note — 20 November 2026: M3 is already present on shared main. On the M1 branch, `/` now renders the landing/funnel page and `/vault` remains the direct M3 entry. The inherited Node 24.19.0 pin and engine range are retained. M1's Node 24.22.1 rerun covers vault model regressions and shared static/build checks only; it does not rerun or replace M3's historical Edge/browser acceptance. Any remaining M2 scaffold or infrastructure decision still belongs to its owners; no approval is asserted here.

## Structure

- `src/app/globals.css`: shared semantic light/dark tokens and central font.
- `src/app/vault/vault.css`: responsive component styles, using the tokens. Tailwind utilities handle composition and spacing.
- `src/app/vault/layout.tsx`: persistent in-memory provider and shell.
- `src/app/vault/[[...segments]]/page.tsx`: vault route family.
- `src/features/vault/model.ts`: typed records, generator and local health hints.
- `provider.tsx`: authenticated encrypted CRUD, in-memory unlocked state, content-free activity and clipboard handling.
- `backend.ts` and `api-contract.ts`: paged API client, encryption adapter and explicit database field mapping.
- `src/app/api/vault/items`: authenticated, owner-scoped ciphertext CRUD routes.
- `login-list.tsx`, `login-form.tsx`, `screens.tsx`: login workflows.
- `password-tools.tsx`: generator and health.
- `supporting-screens.tsx`: notes, folders, activity and state previews.
- `dialogs.tsx`, `ui.tsx`: shared dialogs and primitives.

## Theme and accessibility

Light is default. Shared dark tokens are implemented at `[data-theme="dark"]` on the root for review, with no invented preference persistence or automatic system selection. Typography uses the locally bundled variable font; its OFL licence is in `public/fonts/OFL.txt`. Controls use 12px radii, cards 16px, visible keyboard focus, 44px primary touch targets and reduced-motion handling. Native modal dialogs trap focus, support Escape and restore focus. Inputs have visible labels and inline validation.

## Intentional differences from static copy

- Typography follows the shared guide over the density of the PDF: 16px body, 14px minimum metadata/controls, 22–24px section headings and 18px card headings.
- Font loading uses one root `@font-face` declaration and the locally licensed font; it does not add per-module font loaders.
- Dark rendering remains a preview awaiting the design steward's acceptance. Browser checks do not constitute design approval.

- A fixed sample score and sample common-password list have been removed. The health screen displays only local length and exact-reuse hints, and does not claim to calculate a score.
- Entries are encrypted in the browser before API requests. The API cannot store them until the reviewed database migration is applied to the confirmed development project.
- Locking clears decrypted entries, key material and the generated draft. Existing saved records require the vault passphrase again; an empty vault returns to setup.
- Clipboard cleanup is best effort. After 30 seconds, or when the vault locks/unmounts, the code attempts to read and clear only the unchanged copied value; permission failure is handled without a false guarantee.
- Website values are displayed as text; arbitrary protocols are rejected by forms. External destinations are not automatically opened.
- Activity contains action labels/timestamps only, never passwords, note content or generated values.
- `/vault/states` is a design preview only. The actual access screen reports real API errors; no fake network or save success is presented.

## Backend status

Seeded vault accounts, notes, activity, score values and common-password examples have been removed. The vault starts empty and requires an M2 sign-in plus a separate vault passphrase. A PBKDF2-SHA-256 derived AES-256-GCM key encrypts record payloads in the browser with AAD bound to the owner and item ids; CRUD requests carry ciphertext only. A one-row vault metadata record stores the salt and encrypted passphrase verifier. The key stays in memory and clears on lock, inactivity, sign-out, or tab hide. Server routes verify the bearer session, derive the owner id, filter every operation by that owner, and use the user's JWT so database RLS remains active.

The SQL remains a draft and has not been applied. The reviewer confirmed project ref `gcqfwynvtjjokldpturf`, confirmed that no Developer invite is needed, and verified confirmation-email delivery. Lahiru will apply reviewed SQL and provide its hash. The interim entitlement recommendation is sign-in only, pending M2's final confirmation; any future plan gate must be in server routes. **Do not enter real credentials until the migration is applied and verified and Lahiru explicitly confirms it is safe.** The app does not fall back to sample or browser-stored values on API failures. List requests use an id cursor so vaults are not silently truncated; database inserts are capped at 500 items per owner by the draft trigger.

The generator uses Web Crypto with rejection sampling and a shuffle; selected character categories are guaranteed. Health remains a local length/reuse hint, not a breach check, calibrated strength estimator or M6 score. Production summaries need approved overlapping-count definitions, freshness, ownership and formula contracts. No OpenAI calls belong in the vault.

Folder deletion preserves logins and notes by moving them to Unfiled. Selected bulk actions require confirmation. Values generated for the add form travel only in React state, not URLs or browser storage.

## Validation

Meaningful model tests cover generator constraints, exact reuse semantics, lossless folder deletion, URL protocol rejection and absence of secret content in activity fixtures. Browser tests cover login CRUD/validation, folder/bulk workflows, notes/reveal, generator handoff, lock, mobile overflow and route families. See [the verification record](M3-VERIFICATION.md) for observed results and local setup notes.
