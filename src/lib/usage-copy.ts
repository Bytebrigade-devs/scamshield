/**
 * M4 — the sentence that explains the monthly allowance window.
 *
 * The window is anchored at the plan's activation date (owner instruction, 1 Dec 2026), so the old
 * line "Your monthly allowance starts with your first check" became false for a paid plan: the first
 * check is not what starts the window, the activation date is. A screenshot of the live account page
 * still showed the old sentence under the new numbers (defect D3).
 *
 * Kept pure and separate so the copy is pinned by a test rather than by reading a JSX file, and so a
 * future change to the window has exactly one place to update.
 */

export interface WindowLimits {
  trialTotalChecks: number | null;
}

/**
 * The allowance sentence for the account page.
 *
 * - paid plan (`trialTotalChecks === null`) → the window runs from the plan's start date;
 * - trial → empty, because the card already labels the row "This trial" and the trial's own window
 *   is a 7-day access period, not a monthly allowance.
 */
export function allowanceWindowNote(limits: WindowLimits | null | undefined): string {
  if (!limits || limits.trialTotalChecks !== null) return "";
  return " Your monthly allowance runs from the day your plan started and resets on the date shown below.";
}
