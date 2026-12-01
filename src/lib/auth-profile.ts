/**
 * M2 — ensure a profile row exists for a signed-in account (server only, idempotent).
 *
 * Why this exists: `public.profiles` is written at signup on the app's own route, but not on the client-side
 * `signUp` fallback — that path has no session yet (confirmation is required), so the browser insert is refused by
 * `profiles_own_insert` and the name stays in `user_metadata` only. Accounts created before the name fields existed
 * have no row either. Rather than patch each path, this runs once on the first successful login: the caller is
 * authenticated, the name is read from the account's own metadata, and the row is created if it is missing.
 *
 * Safety properties, all deliberate:
 *   - The subject comes from the **verified token**, never from the request body, so one caller cannot touch another
 *     user's row.
 *   - The name comes from `user_metadata` (the server's view of the account), never from the body, so this cannot be
 *     used to write an arbitrary name.
 *   - `ON CONFLICT DO NOTHING` semantics: an existing row — including one the user has since edited — is never
 *     overwritten. Filling a blank row is a separate edit feature, not this.
 *   - Every failure resolves; a missing row is not worth failing a login.
 */

export type EnsureProfileOutcome = "created" | "existing" | "no-session" | "no-names" | "unavailable";

export interface EnsureProfileDeps {
  /** Resolve the caller from a bearer token. Returns null for an invalid or expired token. */
  userFromToken(token: string): Promise<{ id: string; metadata: Record<string, unknown> } | null>;
  /** Insert the row if absent. Resolves true when a row now exists, false on a storage error. */
  insertIfAbsent(row: { user_id: string; first_name: string; last_name: string }): Promise<boolean>;
}

const MAX_NAME = 100;

/** Trim, drop control/zero-width characters and cap, so the row satisfies the table's own checks. */
export function cleanProfileName(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME)
    .trim();
}

/**
 * The greeting name for an account: "Lahiru" + "Achintha" → "Lahiru Achintha", and "" when neither
 * part is usable. Both parts are cleaned here, so callers may pass raw `user_metadata` values or a
 * row read back from `public.profiles`; the result is a display value, never identity.
 */
export function displayName(first: unknown, last: unknown): string {
  return [cleanProfileName(first), cleanProfileName(last)].filter(Boolean).join(" ");
}

export async function ensureProfile(deps: EnsureProfileDeps, token: string | null | undefined): Promise<EnsureProfileOutcome> {
  if (typeof token !== "string" || token.trim().length === 0) return "no-session";

  let user: { id: string; metadata: Record<string, unknown> } | null;
  try {
    user = await deps.userFromToken(token.trim());
  } catch {
    return "unavailable";
  }
  if (user === null || typeof user.id !== "string" || user.id.length === 0) return "no-session";

  const first = cleanProfileName(user.metadata.first_name);
  const last = cleanProfileName(user.metadata.last_name);
  // Nothing to write: an account that never supplied a name keeps no row, which is what the table's own defaults
  // would produce anyway (an all-empty row is noise, not data).
  if (first.length === 0 && last.length === 0) return "no-names";

  try {
    const ok = await deps.insertIfAbsent({ user_id: user.id, first_name: first, last_name: last });
    return ok ? "created" : "unavailable";
  } catch {
    return "unavailable";
  }
}
