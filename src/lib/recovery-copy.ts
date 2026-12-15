/**
 * M2 — what the reset screen may say about how the mail was (or was not) delivered.
 *
 * Why this is a module and not a ternary in the component: the sentence is a **claim** about delivery,
 * and getting it wrong is exactly the failure that hurt on 2 December 2026. Resend refused
 * `svishwa0800@gmail.com` with a 403 (sender domain not verified, L-09); the screen then fell back to
 * Supabase's `resetPasswordForEmail`, which — as `recovery-code.ts` documents — **answers success while
 * delivering nothing** when the project's SMTP is not configured. The user was left waiting for a mail
 * that was never sent, with nothing on screen to say so.
 *
 * Rules:
 * - the development outbox says plainly that nothing was emailed;
 * - the Supabase fallback says it is a **link** from a backup mailer and names the checks (spam, a few
 *   minutes, delivery may not be configured) — it must never imply a code arrived;
 * - the primary sender says nothing extra, because the code screen already states the window.
 */

export type RecoveryChannel = "m2" | "supabase" | "outbox";

export function recoveryDeliveryNotice(channel: RecoveryChannel): string | null {
  if (channel === "outbox") {
    return "Development mode: nothing was emailed. The code is printed in the server terminal and saved in the .dev-outbox folder.";
  }
  if (channel === "supabase") {
    return "Our main sender refused this address, so the backup mailer was asked to send a reset link. If nothing arrives within a few minutes, check your spam folder — mail delivery may not be configured yet, in which case ask the project owner to reset the password for you.";
  }
  return null;
}
