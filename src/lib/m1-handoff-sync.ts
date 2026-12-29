const KEY = "scamshield.m1.handoff.v1";
let pending = false;

/**
 * Save a valid Module 1 onboarding handoff once the browser has a session: login, signup, or
 * return from an email confirmation link. Never blocks or fails authentication.
 */
export async function syncOnboardingHandoff(token: string | null | undefined): Promise<void> {
  if (!token || pending || typeof window === "undefined") return;
  pending = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { expiresAt?: unknown } | null;
    if (!parsed || typeof parsed.expiresAt !== "number" || parsed.expiresAt <= Date.now()) {
      window.localStorage.removeItem(KEY);
      return;
    }
    const res = await fetch("/api/m1/preferences", {
      method: "POST",
      cache: "no-store",
      keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: raw,
    });
    if (res.ok || res.status === 400) window.localStorage.removeItem(KEY);
  } catch {
    /* The handoff stays in the browser and is retried until it expires. */
  } finally {
    pending = false;
  }
}
