/**
 * M2 — signup outcome helpers (pure; no network, no environment, no Supabase import).
 *
 * Why this exists: when an email already has an account, the two signup paths learn it differently and one of them
 * is silent. The app's own route answers `409`; Supabase's `signUp` (the fallback used when the route answers
 * 502/503) answers a deliberately obfuscated success so that a stranger cannot probe the address list. Without a
 * check, that second path told the user to look in an inbox where nothing was sent.
 *
 * These helpers are the single place that decides "this address already has an account", so both paths show the same
 * sentence and the same way forward. Tested under `node --test` because the auth screens are not in the Playwright
 * suite.
 */

/**
 * The one message both paths show once an address is known to be taken.
 *
 * It covers the two account states on purpose: a confirmed account is reached by logging in, and an unconfirmed one
 * is reached by logging in and using "Resend confirmation email" (which the login screen offers for exactly that
 * case). Saying only "log in" would be wrong for half of them.
 */
export const EXISTING_ACCOUNT_MESSAGE =
  "This email already has an account. Log in to continue — if you never confirmed it, the login screen offers " +
  "\"Resend confirmation email\".";

/**
 * True when a `signUp` result means "that address already has an account".
 *
 * With email confirmation enabled, Supabase answers a duplicate signup with a user-shaped object whose `identities`
 * array is **empty**, rather than an error, so that a stranger cannot enumerate the address list. An empty array is
 * therefore the only client-side signal that the address is taken — and, deliberately, it is checked before the
 * profile row is written or the "check your email" state is shown.
 *
 * Ping-pong safety: anything we cannot recognise returns `false`, which keeps the old behaviour (assume it worked)
 * instead of blocking a genuine new signup if Supabase ever changes the shape.
 */
export function isExistingAccountSignUp(data: unknown): boolean {
  if (data === null || typeof data !== "object") return false;
  const user = (data as { user?: unknown }).user;
  if (user === null || typeof user !== "object") return false;
  const identities = (user as { identities?: unknown }).identities;
  return Array.isArray(identities) && identities.length === 0;
}

/**
 * True when the route's `409` body is the "already has an account" answer, as opposed to any other refusal.
 * The client already knows a 409 arrived, so this is a guard against a future 409 for a different reason.
 */
export function isExistingAccountResponse(status: number, body: unknown): boolean {
  if (status !== 409) return false;
  if (body === null || typeof body !== "object") return false;
  const error = (body as { error?: unknown }).error;
  return typeof error === "string" && error === EXISTING_ACCOUNT_MESSAGE;
}
