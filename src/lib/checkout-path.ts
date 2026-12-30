import { isCycle, isPlan } from "./plans";

export function checkoutPath(plan: unknown, cycle: unknown) {
  return isPlan(plan) && isCycle(cycle) ? `/checkout?plan=${plan}&cycle=${cycle}` : null;
}

/**
 * Paths a `next` parameter may carry besides a checkout return. The checker sends an anonymous
 * visitor to sign in and must bring them back to itself (29 Nov 2026); nothing else is accepted, so
 * `next` can never become an open redirect.
 */
const RETURN_PATHS = new Set(["/checker", "/account/support"]);

export function checkoutReturnPath(next: string | string[] | undefined) {
  if (typeof next !== "string" || next.includes("#")) return null;
  if (RETURN_PATHS.has(next)) return next;
  if (!next.startsWith("/checkout?")) return null;
  const params = new URLSearchParams(next.slice("/checkout?".length));
  return checkoutPath(params.get("plan"), params.get("cycle"));
}

export function authPath(mode: "login" | "signup", next: string | null) {
  return next ? `/${mode}?next=${encodeURIComponent(next)}` : `/${mode}`;
}