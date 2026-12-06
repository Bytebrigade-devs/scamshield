/**
 * M4-02 — Durable UsagePort: the same quota/daily/burst gate as the in-memory store, but the
 * counting happens in the database so it survives a restart and holds across instances.
 *
 * WHY THIS EXISTS
 * `createInMemoryUsageStore` cannot enforce anything on Vercel: every function instance has its
 * own memory, so a monthly quota, a daily cap and a burst guard were all per instance, and a
 * cold start forgot them (recorded 27 Nov 2026 in `evidence/M4-02-live-verification-20261127.md`).
 * The tables and transaction functions for the durable version were already applied and exercised
 * (`0001`, `0002`; 16-assertion REST harness, 24 Nov 2026) — only the check path never used them.
 *
 * WHAT IT DOES NOT DO
 * - **Provider spend IS reserved now (L-03, owner decision A, 4 Dec 2026).** Each admission holds
 *   `PROVIDER_COST_PER_CHECK_USD` ($0.0025) against a per-subject monthly budget of
 *   `plan quota × that price`, in the same window as the allowance. $0.0025 is ~39 % above the
 *   documented envelope cost ($0.0018), so a reservation cannot under-hold. A budget refusal is
 *   reported as its own reason, because "your usage could not be confirmed" would blame the wrong
 *   thing. The pre-check `BudgetPort` remains only the written-arrangement flag (see check-service).
 * - **The burst window is cross-instance (L-04, fixed 4 Dec 2026).** The guard counts the
 *   subject's reservations created inside the window through the SAME database every instance
 *   shares, so ten cold instances no longer each allow five. The in-memory timestamps remain
 *   only as a cheap pre-check that can refuse without a round trip; they are never the authority.
 *   Honest boundary: count-then-reserve is not one atomic statement, so two instances admitting
 *   in the same instant can still both pass a count of four — the window is shared, the check is
 *   not serialised. Making it atomic needs a SQL change (owner-run), not a code change.
 * - **A failed check closes its spend hold (D-06, 6 Dec 2026).** 0002 refuses to settle a non-completed
 *   reservation that carries no reported charge, and nothing in the app finalises a reconciliation — so a failing
 *   check used to leave its $0.0025 held against the cap for the rest of the window, with no way to close it.
 *   `releaseCheck` now reports the charge the exit actually knows: `limited` → **0** (the provider was never
 *   called), `unavailable` → **the ceiling** (the call happened — a transport failure or unusable output — and the
 *   amount is unknown, so it is never guessed low). The hold is released and the spend recorded in both cases.
 * - **No invented limits.** Quotas arrive as an `Allowance` from the confirmed decision record;
 *   an unconfigured limit is refused by the SQL, never treated as unlimited.
 *
 * FAILURE POLICY — fail closed, and say so honestly
 * If the counting layer cannot be reached, `admitCheck` DENIES with `usage-unavailable` instead of
 * admitting. Admitting without a count is how a spent quota silently becomes unlimited, and the
 * provider call behind it costs money. The user sees a labelled "not now, try again" message —
 * not a safety verdict, and not a silent pass.
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { DEFAULT_LIMITS } from './check-boundary.ts';
import { isAnchorInstant, planStartWindow } from './allowance-window.ts';
import { PROVIDER_COST_PER_CHECK_USD, spendBudgetFor } from './provider-spend.ts';
import type { Allowance, UsageDenial, UsagePort, UsageSubject } from './check-boundary.ts';
import type { DurablePersistence } from './durable-persistence.ts';
import type { QuotaBucket, QuotaPeriodKind, QuotaReservationInput, ReservationRecord } from './persistence-port.ts';

const MONTHLY_MESSAGE = 'The monthly check limit for your plan has been reached.';
const DAILY_MESSAGE = 'The daily check limit for your plan has been reached. Please try again tomorrow.';
const BURST_MESSAGE = 'Too many checks were started in a short time. Wait a minute, then try again.';
const UNAVAILABLE_MESSAGE =
  'Your plan usage could not be confirmed just now, so this check was not started. Please try again in a moment.';
const SPEND_MESSAGE =
  'This check was not started because the service has reached its provider-spend limit for this period. Please try again later.';

/** Length of a first-use-anchored monthly window (review fix #7); mirrors the in-memory store. */
const ANCHORED_MONTH_MS = 30 * 86_400_000;

export type UsageDiagnosticCode = 'admit-unavailable' | 'settle-failed' | 'release-failed';

export interface DurableUsageOptions {
  /** The durable quota port — `createDurableAdapter(...).quota` or any equivalent double. */
  quota: DurablePersistence['quota'];
  /**
   * The spend-bucket reader — `createDurableAdapter(...).budget`. Optional so a caller that has not
   * wired provider spend keeps the previous behaviour; when present, a refusal can name the
   * service's spend cap instead of falling back to "usage could not be confirmed".
   */
  spend?: DurablePersistence['budget'];
  /** Sliding burst window in ms (default from DEFAULT_LIMITS: ≈5 checks/minute). */
  burstWindowMs?: number;
  burstMax?: number;
  /** How long a reservation may sit unconverted before the database may reclaim it. */
  leaseMs?: number;
  /** Injectable id source, so tests are deterministic. */
  newId?: () => string;
  /** Best-effort observer; never allowed to break a check. */
  onDiagnostic?: (code: UsageDiagnosticCode) => void;
}

interface DailyWindow {
  periodStart: number;
  periodEnd: number;
}

/** UTC calendar day containing `now`. */
function dayWindow(now: number): DailyWindow {
  const start = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  return { periodStart: start, periodEnd: start + 86_400_000 };
}

/** UTC calendar month containing `now`. */
function monthWindow(now: number): DailyWindow {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return { periodStart: start, periodEnd: end };
}

function emit(callback: ((code: UsageDiagnosticCode) => void) | undefined, code: UsageDiagnosticCode): void {
  try {
    callback?.(code);
  } catch {
    /* An observer must never break a check. */
  }
}

/**
 * Create a database-backed UsagePort.
 *
 * Ordering mirrors the in-memory store's guarantees: the admission reserves headroom (so
 * simultaneous checks cannot overshoot), only a completed analysis converts the reservation into
 * counted usage, and every non-completed exit releases it. The reservation id is remembered per
 * subject in a FIFO queue, because the `UsagePort` contract carries only the subject key between
 * the three calls.
 */
export function createDurableUsageStore(options: DurableUsageOptions): UsagePort {
  const quota = options.quota;
  const burstWindowMs = options.burstWindowMs ?? DEFAULT_LIMITS.burstWindowMs;
  const burstMax = options.burstMax ?? DEFAULT_LIMITS.burstMax;
  const leaseMs = options.leaseMs ?? 60_000;
  const newId = options.newId ?? (() => crypto.randomUUID());
  /** Per-process burst timestamps: a cheap pre-check only. The DATABASE count is the authority. */
  const burst = new Map<string, number[]>();
  /** Reservation ids in admission order, per subject. */
  const pending = new Map<string, string[]>();

  function burstTimestamps(key: string, now: number): number[] {
    const current = (burst.get(key) ?? []).filter((t) => now - t < burstWindowMs);
    burst.set(key, current);
    return current;
  }

  function pushPending(key: string, reservationId: string): void {
    const queue = pending.get(key) ?? [];
    queue.push(reservationId);
    pending.set(key, queue);
  }

  function shiftPending(key: string): string | null {
    const queue = pending.get(key);
    if (!queue || queue.length === 0) return null;
    const id = queue.shift() as string;
    if (queue.length === 0) pending.delete(key);
    return id;
  }

  async function latestAllowanceBucket(subjectKey: string, kind: QuotaPeriodKind): Promise<QuotaBucket | null> {
    return quota.latestBucket({ subjectKey, periodKind: kind });
  }

  /**
   * The allowance window for this admission.
   *
   * Paid plans (`monthlyAnchor: 'plan-start'`) run from `subscriptions.started_at` in month steps —
   * anchored on the 26th, valid until the 26th of the next month (owner instruction, 1 Dec 2026).
   * The trial (`monthlyAnchor: 'first-use'`) keeps its stored window while it is open, so crossing a
   * calendar-month boundary cannot grant a fresh quota mid-trial. Anything else (no anchor supplied)
   * stays on UTC calendar months, which is the behaviour every earlier build had.
   */
  async function allowanceWindow(allowance: Allowance, subjectKey: string, now: number) {
    if (allowance.monthlyAnchor === 'plan-start' && isAnchorInstant(allowance.anchorStart)) {
      const window = planStartWindow(allowance.anchorStart, now);
      return { periodKind: 'monthly' as QuotaPeriodKind, periodStart: window.start, periodEnd: window.end };
    }
    if (allowance.monthlyAnchor !== 'first-use') {
      return { periodKind: 'monthly' as QuotaPeriodKind, ...monthWindow(now) };
    }
    const existing = await latestAllowanceBucket(subjectKey, 'trial');
    const start = existing !== null && now >= existing.periodStart && now < existing.periodStart + ANCHORED_MONTH_MS
      ? existing.periodStart
      : now;
    return { periodKind: 'trial' as QuotaPeriodKind, periodStart: start, periodEnd: start + ANCHORED_MONTH_MS };
  }

  /**
   * After a refusal, name the window that is actually full instead of guessing.
   *
   * Order matters: the caller's own quota is the most useful thing to name, so the monthly and
   * daily windows are checked first. Only when both are under their limits can a *service-side*
   * cap be the reason, and that is reported as its own `budget` reason — "your usage could not be
   * confirmed" would blame the wrong thing and tell the user to retry a limit that will not move.
   *
   * The spend bucket lives in a different table from the quota buckets, so it is read through the
   * optional `spend` reader rather than inferred. Without that reader the refusal falls back to
   * `usage-unavailable`, which is honest: we would not know which limit refused.
   */
  async function refusalFor(
    subjectKey: string,
    allowance: Allowance,
    daily: DailyWindow,
    allowanceKind: { periodKind: QuotaPeriodKind; periodStart: number },
    budget: NonNullable<QuotaReservationInput['budget']> | null,
  ): Promise<UsageDenial> {
    const [day, plan] = await Promise.all([
      quota.getBucket({ subjectKey, periodKind: 'daily', periodStart: daily.periodStart }),
      quota.getBucket({ subjectKey, periodKind: allowanceKind.periodKind, periodStart: allowanceKind.periodStart }),
    ]);
    const full = (bucket: QuotaBucket | null, limit: number): boolean =>
      bucket !== null && bucket.completedCount + bucket.reservedCount >= limit;
    if (full(plan, allowance.monthly)) return { reason: 'quota-monthly', message: MONTHLY_MESSAGE };
    if (full(day, allowance.daily)) return { reason: 'quota-daily', message: DAILY_MESSAGE };

    if (budget !== null && options.spend !== undefined) {
      try {
        const spend = await options.spend.getBucket(budget.bucket);
        // Same rule the SQL applies: settled spend counts, and the next reservation must fit.
        const exhausted =
          spend !== null &&
          spend.spentAmount + spend.reservedAmount + PROVIDER_COST_PER_CHECK_USD > spend.limitAmount;
        if (exhausted) return { reason: 'budget', message: SPEND_MESSAGE };
      } catch {
        // An unreadable spend bucket is not a spend refusal — fall through to the honest reason.
      }
    }
    // Refused with every counter under its limit: a limit is unconfigured, or a concurrent check
    // took the last slot. Either way counting is not trustworthy, so the check does not run.
    return { reason: 'usage-unavailable', message: UNAVAILABLE_MESSAGE };
  }

  return {
    async admitCheck(subject: UsageSubject, now: number): Promise<UsageDenial | null> {
      const key = subject.key;
      const allowance = subject.allowance;
      // Cheap local refusal first — this process already knows the window is full.
      const seen = burstTimestamps(key, now);
      if (seen.length >= burstMax) return { reason: 'rate-burst', message: BURST_MESSAGE };

      let reservation: ReservationRecord | null = null;
      try {
        // L-04: the shared window. Reservations created inside it count whatever their state —
        // a released or failed check still started here. Capped read: "at least burstMax" is all
        // the guard needs. A failed count falls into the catch below and FAILS CLOSED.
        const recent = await quota.countRecentReservations(key, now - burstWindowMs, burstMax);
        if (recent >= burstMax) return { reason: 'rate-burst', message: BURST_MESSAGE };
        const daily = dayWindow(now);
        const plan = await allowanceWindow(allowance, key, now);
        // L-03: hold provider spend for this check against a per-subject monthly budget derived
        // from the plan's own quota (decision A, 4 Dec 2026). Null here would mean the plan cannot
        // describe a budget, in which case the check runs without a spend reservation — the same
        // behaviour as before, so a broken input never silently refuses a paying user.
        const budget = spendBudgetFor({
          subjectKey: key,
          periodStart: plan.periodStart,
          periodEnd: plan.periodEnd,
          monthlyQuota: allowance.monthly,
        });
        reservation = await quota.reserve({
          subjectKey: key,
          requestKey: newId(),
          now,
          leaseMs,
          dailyBucket: { periodKind: 'daily', periodStart: daily.periodStart, periodEnd: daily.periodEnd, limit: allowance.daily },
          allowanceBucket: {
            periodKind: plan.periodKind,
            periodStart: plan.periodStart,
            periodEnd: plan.periodEnd,
            limit: allowance.monthly,
          },
          budget,
        });
        if (reservation === null) return await refusalFor(key, allowance, daily, plan, budget);
      } catch {
        // Fail closed: without a count the check would spend uncounted quota and money.
        emit(options.onDiagnostic, 'admit-unavailable');
        return { reason: 'usage-unavailable', message: UNAVAILABLE_MESSAGE };
      }

      burstTimestamps(key, now).push(now);
      pushPending(key, reservation.id);
      return null;
    },

    async recordCompletion(subject: { key: string }, now: number): Promise<void> {
      const reservationId = shiftPending(subject.key);
      if (reservationId === null) return; // nothing was reserved in this process
      try {
        const settled = await quota.settle(reservationId, { analysisStatus: 'completed' }, now);
        if (settled) return;
      } catch {
        /* fall through to the reconciliation path */
      }
      try {
        // Exactly-once settlement failed. Record the outcome so the row is not left dangling in
        // `reserved`; the functions settle quota here and keep only provider spend open.
        await quota.markReconciliationRequired(reservationId, 'completed', now);
      } catch {
        emit(options.onDiagnostic, 'settle-failed');
      }
    },

    async releaseCheck(subject: { key: string }, terminalStatus?: 'limited' | 'unavailable', now?: number): Promise<void> {
      const reservationId = shiftPending(subject.key);
      if (reservationId === null) return;
      const status = terminalStatus ?? 'unavailable';
      // D-06 (6 Dec 2026): report the charge this exit knows, so the spend hold is SETTLED instead
      // of stranded. 0002 refuses a non-completed settlement that carries no amount, and nothing in
      // the app ever finalises a reconciliation — so before this, a failed check held its $0.0025
      // against the cap for the rest of the window with no way to close it.
      //   limited    = the provider was never called (budget port denied, or unconfigured): zero.
      //   unavailable = the call DID happen (transport failure, or output that failed validation):
      //                 the amount is unknown, so settle the recorded ceiling. Never guess low.
      const actualSpend = status === 'limited' ? 0 : PROVIDER_COST_PER_CHECK_USD;
      // The boundary passes its clock; the epoch-ms fallback exists only for direct callers.
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
      try {
        const settled = await quota.settle(reservationId, { analysisStatus: status, actualSpend }, at);
        if (settled) return;
      } catch {
        /* fall through */
      }
      try {
        await quota.markReconciliationRequired(reservationId, status, at);
      } catch {
        emit(options.onDiagnostic, 'release-failed');
      }
    },
  };
}
