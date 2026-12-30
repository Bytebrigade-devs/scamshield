# ScamShield

Digital safety platform combining a **password vault**, an **AI-powered scam checker** (OpenAI), and a **Digital Safety Score** — with a marketing funnel, mocked subscription paywall, and admin back office.

IS2901 Software Development Project · Group **Byte Brigade** · University of Moratuwa, FIT · 2026–2027

> ⚠ All payment handling is **mocked**. No real payment gateway or card data, ever.

## Tech Stack

- Next.js (React) — frontend + backend (API routes keep the OpenAI key server-side)
- Supabase (PostgreSQL + Auth)
- Tailwind CSS
- OpenAI API (only external dependency)
- Recharts (admin analytics)

## Modules

| # | Module | Owner |
|---|--------|-------|
| 1 | Landing Page, Onboarding & Growth | Suraji (@SurajiSaundarya) |
| 2 | Signup, Paywall & Subscription | Lahiru Achintha (@lahiruachintha23-bit) |
| 3 | Password Vault | Prashni (@Prasnida) |
| 4 | AI Scam Checker | Svishwa (@Svishwa2004) |
| 5 | Admin Dashboard, Analytics & Operations | Vishmi (@Vish-Himaya) |
| 6 | Digital Safety Score | shared across modules — coordinator: Suraji (@SurajiSaundarya) |

*All five module owners assigned by 18 Oct 2026; the Module 6 coordinator and each member's score slice were confirmed the same day, and the coordinator was reassigned to Suraji (@SurajiSaundarya) on 25 Oct 2026. The second hats are confirmed at the ownership meeting.*

## Workflow Rules (all members)

- `main` is protected — never push directly; work on feature branches (`feat/m3-vault-crud`)
- Every change reaches `main` through a Pull Request. **@Svishwa2004 reviews and merges** — no teammate approval is required, and the merge button is disabled for everyone else
- Commit small and often **from your own GitHub account** — commit history is your individual-contribution evidence at code review and viva
- Shared schema changes: update the schema doc and flag affected module owners in the PR description

See [GITHUB-GUIDE.md](GITHUB-GUIDE.md) for the full beginner walkthrough.

## Theme & Typography (all members)

Every module's UI must follow the shared team spec: see [docs/THEME-AND-TYPOGRAPHY.md](docs/THEME-AND-TYPOGRAPHY.md) — colours, fonts, buttons and surfaces are defined there; don't invent module-local styling.

## Run the Module 3 frontend

The shared `.nvmrc` remains Node.js 24.19.0 with pnpm 11.25.0. M3 originally validated that runtime. Shared CI and the M1 follow-up use Node.js 24.22.1 explicitly; this module does not change the shared pin or engine range. See the M1 verification record for the scope and limits of that rerun.

```bash
pnpm install
pnpm dev
```

Open http://127.0.0.1:3000/vault. The home route now opens the Module 1 landing page; the vault remains available directly at `/vault`. No environment variables or external service credentials are needed for this frontend preview.

The implementation follows all 30 supplied vault frames using Next.js App Router, React, Tailwind CSS v4, semantic theme tokens and a locally hosted Plus Jakarta Sans font. Logins, notes, folders, generator, health, activity, lock, mobile layouts and dialogs are interactive. See [the M3 frontend guide](docs/M3-FRONTEND.md) for the frame-to-route map and integration boundaries.

This branch uses synthetic, in-memory records. Refreshing or locking resets demo changes. Supabase authentication, encrypted persistence, entitlement enforcement, production health estimation and the safety score formula remain backend integration work. Do not enter real credentials.

```bash
pnpm typecheck
pnpm lint
pnpm test:vault
pnpm build
# With Microsoft Edge installed; Playwright starts its own local server:
pnpm test:browser
```

The existing M4 source and tests are retained. The new app scaffold is Next.js 16; align the framework baseline with the M2 branch before merging shared infrastructure into main. Development and build scripts use Webpack. See [verification results and local setup notes](docs/M3-VERIFICATION.md).

## Run the Module 6 frontend

Use the shared root checkout, `.nvmrc` and pnpm 11.25.0: `pnpm install --frozen-lockfile`, then `pnpm dev`. Open http://127.0.0.1:3000/safety-score directly. The home-page destination is independent of this module's mount and M1's merge order. No API key is required for its labelled synthetic preview.

Run `pnpm test:m6`, `pnpm lint`, `pnpm typecheck` and `pnpm build`. Shared CI includes the M6 model/service suite when present. See [the frontend guide](docs/M6-FRONTEND.md), [draft producer mapping](docs/m6/integration.md) and [verification/remaining acceptance](docs/m6/verification.md). The checklist's 65-to-90 demonstration is illustrative; the integrated score remains unavailable until a reviewed service and approved scoring policy exist.

## Run the Module 1 frontend

From the repository root, use the shared Node/pnpm versions on Windows, macOS or Linux. The follow-up validation runtime is Node.js 24.22.1, matching shared CI; `.nvmrc` remains 24.19.0:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open http://127.0.0.1:3000/ for the landing page, then `/onboarding`, `/benefits`, `/share`, `/privacy` and `/signup`. Module 1 is part of the shared application, with one root manifest, pnpm lockfile, font and theme. The signup handoff uses M2's connected account signup route; the legacy `/signup-preview` URL redirects to `/signup`.

```bash
pnpm test:m1
pnpm typecheck
pnpm lint
pnpm build
```

See [the M1 frontend guide](docs/M1-FRONTEND.md), [integration boundaries](docs/m1/integration.md) and [verification results](docs/m1/verification.md). Events and experiments remain disabled by default pending the M2/M5 X-02 agreement.

## Module 2 — signup, paywall and subscription (this branch)

This branch carries the Module 2 work onto the shared Next.js 16 / Tailwind CSS 4 baseline, so it can be reviewed against `main` directly.

- Routes: `/signup`, `/login`, `/forgot-password`, `/reset-password`, `/pricing`, `/checkout`, `/account/subscription`. The shared home route still redirects to `/vault`; open the Module 2 screens by URL.
- API: `GET`, `PUT`, `POST` and `DELETE` on `/api/subscription`. The route verifies the Supabase bearer token, reads only that user's row and performs writes with the server-only service role key.
- Access rules: `src/lib/entitlement.ts`; schema and RLS: `docs/m2-schema.sql`.
- Environment: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, server-only `SUPABASE_SERVICE_ROLE_KEY`. Set `NEXT_PUBLIC_M2_MODE=demo` for the browser-only presentation and restart the dev server.
- Validation: `pnpm test:subscription`, `pnpm typecheck`, `pnpm build`.
- Payments remain simulated: no gateway, and no card numbers or security codes enter requests or storage.
- Styling: `src/app/globals.css` declares the semantic tokens once in a CSS-first `@theme` block, which emits both the CSS variables and the utilities (`bg-surface`, `text-brand`, `rounded-card`, `shadow-surface`); there is no JavaScript Tailwind config.

Setup, email delivery and API details: [docs/M2-BACKEND.md](docs/M2-BACKEND.md).
