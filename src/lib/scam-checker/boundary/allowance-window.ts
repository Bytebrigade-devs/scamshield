/**
 * M4 — the paid monthly allowance window, anchored at the plan's start date.
 *
 * WHAT CHANGED AND WHY (owner instruction, 1 December 2026)
 * A paid plan's monthly quota used to run in UTC calendar months (`1 Nov → 1 Dec`). The owner's rule is
 * the plan's own cycle: *"month should be calculated … from the day user activated the plan. If a user
 * activated a plan on 26th, monthly quota and usage are valid up to next month's 26."*
 *
 * So the window is a **month step from the anchor** — `[anchor + k months, anchor + (k+1) months)` — not
 * a 30×24h block. The difference only shows in long months: a fixed 30-day block anchors 26 Jan at
 * 25 Feb and drifts a day every cycle, while a month step keeps the 26th. The month step also matches
 * how M2 already sets `renewals_at` (`billingEnd` in `src/lib/entitlement.ts` uses `+N months`).
 *
 * WHY IT LIVES HERE, PURE
 * Both the enforcing store (`durable-usage-store`, `usage-store`) and the read path (`/api/usage`) must
 * compute the SAME instant, or the page reports one window while the gate enforces another. One helper,
 * no clock, no environment, tested against the calendar edges that bite: 31st anchors, February, leap
 * years and a timestamp exactly on the boundary.
 *
 * CLAMPING RULE (matches PostgreSQL `timestamptz + interval 'N months'`, which the backfill SQL uses):
 * the day-of-month is kept where possible and clamped to the target month's last day. So an anchor on
 * the 31st reads Jan 31 → Feb 28/29 → Mar 31 — it returns to the 31st, it does not stick to the 28th.
 */

const MS_PER_DAY = 86_400_000;

export interface AllowanceWindow {
  /** Inclusive start, epoch ms. */
  start: number;
  /** Exclusive end, epoch ms. */
  end: number;
}

/** True when `value` can be used as an anchor instant. */
export function isAnchorInstant(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * `anchor + months` in UTC, keeping the time of day and clamping the day to the target month's length.
 * `months` may be negative; month overflow rolls the year.
 */
export function addMonthsClamped(anchorMs: number, months: number): number {
  const d = new Date(anchorMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  // Date.UTC normalises an out-of-range month; the "day 0" trick gives the last day of the target month.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(
    year,
    month,
    Math.min(day, lastDay),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    d.getUTCMilliseconds(),
  );
}

/** How many whole month steps separate `anchor` from `now` (0 before the anchor has begun). */
export function wholeMonthsSince(anchorMs: number, nowMs: number): number {
  if (!isAnchorInstant(anchorMs) || !isAnchorInstant(nowMs)) return 0;
  if (nowMs < anchorMs) return 0;
  const a = new Date(anchorMs);
  const n = new Date(nowMs);
  let months = (n.getUTCFullYear() - a.getUTCFullYear()) * 12 + (n.getUTCMonth() - a.getUTCMonth());
  if (months < 0) months = 0;
  // Clamping can push a step forward (31 Jan + 1 month > 28 Feb), so verify both directions.
  while (months > 0 && addMonthsClamped(anchorMs, months) > nowMs) months -= 1;
  while (addMonthsClamped(anchorMs, months + 1) <= nowMs) months += 1;
  return months;
}

/**
 * The anchored monthly window that contains `now`.
 *
 * Before the anchor it returns the first window `[anchor, anchor + 1 month)`, so callers never see a
 * negative or inverted range; the access gate refuses checks before a plan starts anyway.
 */
export function planStartWindow(anchorMs: number, nowMs: number): AllowanceWindow {
  const months = wholeMonthsSince(anchorMs, nowMs);
  return { start: addMonthsClamped(anchorMs, months), end: addMonthsClamped(anchorMs, months + 1) };
}

/** Days in a window, for diagnostics only (a month step is not a fixed number of days). */
export function windowDays(window: AllowanceWindow): number {
  return Math.round((window.end - window.start) / MS_PER_DAY);
}
