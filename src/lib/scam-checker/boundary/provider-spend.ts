/**
 * M4 — provider-spend reservation (L-03). Owner decision A, 4 December 2026.
 *
 * WHAT THIS CLOSES
 * Until now the durable gate passed `budget: null` on purpose, because no per-check price was approved: `m4_reserve_check`
 * could hold spend capacity, but nothing told it how much. So provider spend was uncapped per check — one failed release
 * path, and the ceiling is whatever the gateway allows.
 *
 * THE APPROVED NUMBERS (recorded, not invented):
 *   - recorded rates: USD 0.20 / 1M input, USD 1.20 / 1M output (re-verified 19 Nov 2026)
 *   - documented envelope worst case (3,000 in / 1,000 out) = **$0.0018** per check
 *   - realistic measured prompt (1,800 in / 600 out)          = **$0.00108** per check
 *   - **reserved per check = $0.0025** — ≈39 % above the envelope, so a reservation cannot under-hold even if the prompt
 *     grows to the 2,000-character input cap
 *   - **monthly limit = plan quota × $0.0025**, so the ceiling is bounded by what that user could consume:
 *     sentinel 60 → $0.15, guardian 200 → $0.50, aegis 600 → $1.50
 *
 * WHY PER SUBJECT, NOT ONE GLOBAL CAP: a single product-wide number has to be guessed and re-tuned whenever a user is added.
 * This one is derived from the plan the caller already holds, and it stays far below what that user pays (LKR 490/990/1,990).
 *
 * WHAT THIS DOES NOT DO
 * - It does not approve spend. The owner approved the per-check amount on 4 Dec 2026; the written funding arrangement and the
 *   provider-side cap were already recorded (15 Nov, closed 19 Nov). This module only gives the gate a number to reserve.
 * - It does not settle actual cost. Settlement keeps using the reserved amount unless an actual figure is supplied — an
 *   under-count is impossible, an over-count is bounded by the reservation. **Since D-06 (6 Dec 2026) an actual figure IS
 *   supplied on the two non-completed exits**, because 0002 refuses to settle them without one and nothing in the app
 *   finalises a reconciliation: `limited` settles at 0 (the provider was never called) and `unavailable` settles at this
 *   ceiling (the call happened, the amount is unknown). The hold is therefore closed, never stranded.
 * - It does not round to money-precision: values are cents-of-a-cent and PostgreSQL stores them as `numeric(20,8)`.
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import type { QuotaReservationInput } from './persistence-port.ts';

/** Approved reservation per check, USD. See the header for the arithmetic it comes from. */
export const PROVIDER_COST_PER_CHECK_USD = 0.0025;

/** Every budget row is USD; `m4_reserve_check` refuses a currency change on an existing period. */
export const SPEND_CURRENCY = 'USD';

/** Budget rows are per subject per allowance window, so they cannot leak between users or months. */
export const SPEND_BUDGET_KEY_PREFIX = 'm4-provider-spend:';

/** `numeric(20,8)` precision, applied here so comparisons match what the database will store. */
const round8 = (value: number): number => Math.round(value * 1e8) / 1e8;

/** The monthly spend ceiling for a plan: its check quota at the approved per-check price. */
export function monthlySpendLimitUsd(monthlyQuota: number): number | null {
  if (!Number.isFinite(monthlyQuota) || monthlyQuota <= 0) return null;
  return round8(monthlyQuota * PROVIDER_COST_PER_CHECK_USD);
}

/** The budget payload for one admission, or null when the inputs cannot describe a budget. */
export function spendBudgetFor(input: {
  subjectKey: string;
  periodStart: number;
  periodEnd: number;
  monthlyQuota: number;
}): NonNullable<QuotaReservationInput['budget']> | null {
  const subject = input.subjectKey?.trim() ?? '';
  if (subject === '') return null;
  if (!Number.isFinite(input.periodStart) || !Number.isFinite(input.periodEnd)) return null;
  if (input.periodEnd <= input.periodStart) return null;
  const limitAmount = monthlySpendLimitUsd(input.monthlyQuota);
  if (limitAmount === null) return null;
  return {
    bucket: { budgetKey: `${SPEND_BUDGET_KEY_PREFIX}${subject}`, periodStart: input.periodStart },
    periodEnd: input.periodEnd,
    currency: SPEND_CURRENCY,
    limitAmount,
    reservedAmount: PROVIDER_COST_PER_CHECK_USD,
  };
}
