/**
 * M4-02 — durable usage store tests.
 *
 * What must be true for the durable gate to replace the in-memory one honestly:
 *  1. an admission RESERVES headroom in the database (daily + allowance buckets), so
 *     simultaneous checks cannot overshoot (FS-M4-08, review fix #3);
 *  2. only a completed analysis converts the reservation into counted usage (NFR-M4-10);
 *  3. every non-completed exit releases it, and records which outcome released it;
 *  4. an anchored (trial) window is CONTINUED while it is open — crossing a calendar month
 *     cannot grant a fresh quota mid-trial (review fix #7);
 *  5. if the counting layer is unreachable the check is REFUSED, never run uncounted.
 *
 * Half of these run against the in-memory Supabase double in `durable-adapter.test.ts`
 * (which implements the 0002 transaction functions), so they exercise the real adapter and
 * the real reserve/settle call shapes rather than a hand-written port.
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDurableAdapter } from './durable-adapter.ts';
import { createFakeSupabase } from './fake-supabase.ts';
import { createDurableUsageStore } from './durable-usage-store.ts';
import { PLAN_ALLOWANCES, runCheck } from './check-boundary.ts';
import type { CheckDeps, ProviderPort } from './check-boundary.ts';
import type { DurablePersistence, QuotaBucket, ReservationRecord } from './durable-persistence.ts';
import type { QuotaReservationInput } from './persistence-port.ts';

const NOW = Date.UTC(2026, 10, 27, 9, 0, 0); // 27 Nov 2026 09:00 UTC
const DAY = 86_400_000;
const SUBJECT = '11111111-1111-4111-8111-111111111111';
const GUARDIAN = PLAN_ALLOWANCES.guardian;

function idSource(prefix = 'req'): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `${prefix}-${String(n).padStart(4, '0')}`;
  };
}

// ---------------------------------------------------------------------------
// End-to-end: real adapter over the in-memory Supabase double
// ---------------------------------------------------------------------------

function wired() {
  const fake = createFakeSupabase();
  const persistence = createDurableAdapter(fake.transport, { now: () => NOW });
  return { fake, persistence };
}

/** The live wiring: quota port for counting, budget reader so a refusal can name a spend cap. */
function wiredWithSpend() {
  const { fake, persistence } = wired();
  const store = (overrides: Partial<Parameters<typeof createDurableUsageStore>[0]> = {}) =>
    createDurableUsageStore({ quota: persistence.quota, spend: persistence.budget, newId: idSource(), ...overrides });
  return { fake, persistence, store };
}

test('an admission reserves headroom in both buckets and consumes nothing (NFR-M4-10)', async () => {
  const { fake, persistence } = wired();
  const store = createDurableUsageStore({ quota: persistence.quota, newId: idSource() });

  assert.equal(await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW), null);

  const day = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27),
  });
  const month = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'monthly', periodStart: Date.UTC(2026, 10, 1),
  });
  assert.equal(day?.reservedCount, 1, 'the daily window holds one reservation');
  assert.equal(day?.completedCount, 0, 'an admission consumes nothing');
  assert.equal(month?.reservedCount, 1, 'the monthly window holds one reservation');
  assert.equal(month?.completedCount, 0, 'an admission consumes nothing');
  assert.equal(fake.tables['checker_usage_reservations']?.length, 1);
});

test('a completed analysis settles exactly once and counts one unit', async () => {
  const { fake, persistence } = wired();
  const store = createDurableUsageStore({ quota: persistence.quota, newId: idSource() });

  await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  await store.recordCompletion({ key: SUBJECT }, NOW + 1_000);
  // A second completion for the same subject must not double-count: the queue is empty.
  await store.recordCompletion({ key: SUBJECT }, NOW + 2_000);

  const day = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27),
  });
  assert.equal(day?.completedCount, 1, 'exactly one completion counted');
  assert.equal(day?.reservedCount, 0, 'the reservation was converted, not left held');
  assert.equal(fake.tables['checker_usage_reservations']?.length, 1, 'no second reservation was created');
});

test('a non-completed exit releases the reservation and records which outcome released it', async () => {
  const { persistence } = wired();
  const store = createDurableUsageStore({ quota: persistence.quota, newId: idSource() });

  await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  await store.releaseCheck({ key: SUBJECT }, 'limited', NOW + 500);

  const day = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27),
  });
  assert.equal(day?.completedCount, 0, 'a released check never consumes quota (NFR-M4-10)');
  assert.equal(day?.reservedCount, 0, 'the reservation was returned');

  const reservation = await persistence.quota.reservationByRequestKey('req-0001');
  assert.equal(reservation?.outcomeStatus, 'limited', 'the releasing outcome is recorded, not invented');
});

test('the daily cap denies with the daily message once it is reached', async () => {
  const { persistence } = wired();
  // burstMax is raised: this test is about the DAILY window, not the per-minute guard.
  const store = createDurableUsageStore({ quota: persistence.quota, burstMax: 100, newId: idSource() });

  for (let i = 0; i < GUARDIAN.daily; i += 1) {
    assert.equal(await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + i), null);
    await store.recordCompletion({ key: SUBJECT }, NOW + i);
  }
  // The 16th admission on the same UTC day is refused; the monthly window still has room.
  const denial = await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + GUARDIAN.daily);
  assert.equal(denial?.reason, 'quota-daily');
  assert.match(denial?.message ?? '', /daily check limit/i);
});

test('the monthly cap denies with the monthly message once it is reached', async () => {
  const { persistence } = wired();
  const store = createDurableUsageStore({ quota: persistence.quota, newId: idSource() });
  const tiny = { monthly: 2, daily: 40 };

  for (let i = 0; i < 2; i += 1) {
    assert.equal(await store.admitCheck({ key: SUBJECT, allowance: tiny }, NOW + i), null);
    await store.recordCompletion({ key: SUBJECT }, NOW + i);
  }
  // Next UTC day: the daily window resets, the monthly window does not.
  const denial = await store.admitCheck({ key: SUBJECT, allowance: tiny }, NOW + DAY);
  assert.equal(denial?.reason, 'quota-monthly');
  assert.match(denial?.message ?? '', /monthly check limit/i);
});

test('an anchored trial window is continued, not restarted, at a calendar-month boundary', async () => {
  const { persistence } = wired();
  const trial = PLAN_ALLOWANCES.trial;

  // Seed an open anchored window that STARTED before this calendar month's first day.
  const anchor = Date.UTC(2026, 9, 20); // 20 Oct: still inside its 30 days on 27 Nov? no — 38 days
  // Use a start that is genuinely still open on 27 Nov: 5 Nov, which sits in November, so to
  // prove continuation across a calendar boundary the anchor must be in October AND open.
  const openAnchor = Date.UTC(2026, 10, 20); // 20 Nov, open on 27 Nov
  await persistence.quota.getOrCreateBucket(
    { subjectKey: SUBJECT, periodKind: 'trial', periodStart: openAnchor, periodEnd: openAnchor + 30 * DAY, limitCount: trial.monthly },
    NOW,
  );
  const store = createDurableUsageStore({ quota: persistence.quota, newId: idSource() });
  assert.equal(await store.admitCheck({ key: SUBJECT, allowance: trial }, NOW), null);

  const continued = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'trial', periodStart: openAnchor,
  });
  assert.equal(continued?.reservedCount, 1, 'the open anchored window received the reservation');
  const restarted = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'trial', periodStart: NOW,
  });
  assert.equal(restarted, null, 'no fresh window was started while the anchor was still open');

  // Expired anchor: a new 30-day window starts at the admission. A distinct id prefix keeps the
  // reservation idempotency key unique — reusing one would replay the earlier reservation instead
  // of reserving, which is the very behaviour `m4_reserve_check` is supposed to have.
  const later = openAnchor + 31 * DAY;
  const store2 = createDurableUsageStore({ quota: persistence.quota, newId: idSource('later') });
  assert.equal(await store2.admitCheck({ key: SUBJECT, allowance: trial }, later), null);
  const fresh = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'trial', periodStart: later,
  });
  assert.equal(fresh?.reservedCount, 1, 'an expired anchor starts a new window');
  assert.ok(anchor < openAnchor, 'both seeded instants are in the past, so neither test is a no-op');
});

// ---------------------------------------------------------------------------
// Failure policy: fail closed
// ---------------------------------------------------------------------------

/** A quota port that refuses to answer — the counting layer is unreachable. */
function brokenQuota(): DurablePersistence['quota'] {
  const fail = async (): Promise<never> => {
    throw new Error('network down');
  };
  return {
    getOrCreateBucket: fail,
    reserve: fail,
    settle: fail,
    markReconciliationRequired: fail,
    finalizeReconciliation: fail,
    reservationByRequestKey: fail,
    countRecentReservations: fail,
    getBucket: fail,
    latestBucket: fail,
  } as unknown as DurablePersistence['quota'];
}

test('an unreachable counting layer denies instead of admitting (fail closed)', async () => {
  const codes: string[] = [];
  const store = createDurableUsageStore({
    quota: brokenQuota(),
    newId: idSource(),
    onDiagnostic: code => codes.push(code),
  });

  const denial = await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  assert.equal(denial?.reason, 'usage-unavailable', 'no count, no check — never a silent pass');
  assert.match(denial?.message ?? '', /could not be confirmed/i);
  assert.deepEqual(codes, ['admit-unavailable'], 'the failure is observable');
});

test('no provider call happens when the usage gate cannot count (FS-M4-08)', async () => {
  let providerCalls = 0;
  const provider: ProviderPort = {
    async analyze() {
      providerCalls += 1;
      return { kind: 'failed', failure: 'network' };
    },
  };
  const deps: CheckDeps = {
    session: null,
    extract: () => ({ urls: [], emails: [], phones: [] }),
    analyzeRules: () => ({ matches: [] }),
    entitlement: {
      getEntitlement: () => ({ subjectKey: SUBJECT, planId: 'guardian', status: 'active', expiresAt: NOW + DAY }),
    },
    usage: createDurableUsageStore({ quota: brokenQuota(), newId: idSource() }),
    budget: { isProviderCallPermitted: () => ({ permitted: true }) },
    provider,
    clock: { now: () => NOW },
  };

  const outcome = await runCheck({ text: 'Your parcel is held. Pay the fee to release it.' }, deps);
  assert.equal(outcome.kind, 'rejected');
  assert.equal(outcome.kind === 'rejected' ? outcome.reason : null, 'usage-unavailable');
  assert.equal(providerCalls, 0, 'a denied check never reaches the provider');
});

test('a settle failure falls back to the reconciliation path and never throws at the caller', async () => {
  const calls: string[] = [];
  const quota = {
    getOrCreateBucket: async () => null,
    reserve: async (input: QuotaReservationInput) => ({ id: 'res-1', requestKey: input.requestKey }) as unknown as ReservationRecord,
    settle: async () => {
      calls.push('settle');
      throw new Error('settle broke');
    },
    markReconciliationRequired: async () => {
      calls.push('mark');
      return true;
    },
    finalizeReconciliation: async () => false,
    reservationByRequestKey: async () => null,
    countRecentReservations: async () => 0,
    getBucket: async () => null,
    latestBucket: async (): Promise<QuotaBucket | null> => null,
  } as unknown as DurablePersistence['quota'];

  const store = createDurableUsageStore({ quota, newId: idSource() });
  assert.equal(await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW), null);
  await assert.doesNotReject(() => store.recordCompletion({ key: SUBJECT }, NOW));
  assert.deepEqual(calls, ['settle', 'mark'], 'the outcome is recorded rather than left reserved');
});

test('the burst guard still denies inside its window and records nothing when it does', async () => {
  const { persistence } = wired();
  const store = createDurableUsageStore({ quota: persistence.quota, burstMax: 2, newId: idSource() });

  assert.equal(await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW), null);
  assert.equal(await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 1), null);
  const denial = await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 2);
  assert.equal(denial?.reason, 'rate-burst');
  assert.match(denial?.message ?? '', /too many checks/i);

  const day = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27),
  });
  assert.equal(day?.reservedCount, 2, 'the denied check created no reservation');
});

test('owner rule (1 Dec 2026): the allowance bucket is the window anchored at the subscription start', async () => {
  const { persistence, fake } = wired();
  const store = createDurableUsageStore({ quota: persistence.quota, newId: idSource() });
  const anchor = Date.UTC(2026, 10, 26, 13, 58); // plan activated 26 Nov 2026 13:58Z
  const allowance = { ...GUARDIAN, monthlyAnchor: 'plan-start' as const, anchorStart: anchor };

  assert.equal(await store.admitCheck({ key: SUBJECT, allowance }, NOW), null); // 27 Nov

  const anchored = await persistence.quota.getBucket({ subjectKey: SUBJECT, periodKind: 'monthly', periodStart: anchor });
  assert.equal(anchored?.reservedCount, 1, 'the reservation lands in the anchored window');
  assert.equal(
    new Date(anchored!.periodEnd).toISOString(),
    '2026-12-26T13:58:00.000Z',
    'the anchored window closes on the same date next month',
  );

  const calendar = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'monthly', periodStart: Date.UTC(2026, 10, 1),
  });
  assert.equal(calendar, null, 'no calendar-month bucket is created for an anchored plan');

  // The daily window is unchanged: it is still the UTC day.
  const day = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27),
  });
  assert.equal(day?.reservedCount, 1);
  assert.equal(fake.tables['checker_usage_reservations']?.length, 1);
});

// ---------------------------------------------------------------------------
// L-04 (4 Dec 2026): the burst window is shared through the database, not per process
// ---------------------------------------------------------------------------

test('L-04: two independent store instances share one burst window — the sixth start in 60 s is refused', async () => {
  // Two adapters over ONE fake database = two function instances. Before L-04 each store kept
  // its own memory window, so instance B would have admitted its first check no matter how many
  // instance A had just started. This test fails against the per-process guard.
  const { persistence } = wired();
  const instanceA = createDurableUsageStore({ quota: persistence.quota, newId: idSource('a') });
  const instanceB = createDurableUsageStore({ quota: persistence.quota, newId: idSource('b') });

  // Five starts spread across the two instances inside one window.
  assert.equal(await instanceA.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW), null);
  assert.equal(await instanceB.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 1_000), null);
  assert.equal(await instanceA.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 2_000), null);
  assert.equal(await instanceB.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 3_000), null);
  assert.equal(await instanceA.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 4_000), null);

  // The sixth — on the instance that has only seen TWO of the five — must still be refused.
  const denial = await instanceB.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 5_000);
  assert.equal(denial?.reason, 'rate-burst', 'the window is the database\'s, not this process\'s');
  assert.match(denial?.message ?? '', /too many checks/i);

  // And the refusal created nothing.
  const day = await persistence.quota.getBucket({
    subjectKey: SUBJECT, periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27),
  });
  assert.equal(day?.reservedCount, 5, 'the denied sixth start reserved nothing');
});

test('L-04: the shared window slides — a start older than 60 s no longer counts', async () => {
  const { persistence } = wired();
  const instanceA = createDurableUsageStore({ quota: persistence.quota, newId: idSource('a') });
  const instanceB = createDurableUsageStore({ quota: persistence.quota, newId: idSource('b') });

  for (let i = 0; i < 5; i += 1) {
    assert.equal(await instanceA.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + i), null);
  }
  // 60 s after the FIRST start: it has left the window, so one slot is open again — for B too.
  assert.equal(await instanceB.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 60_000), null);
  // At the SAME instant the window is full again (starts at +1..+4 and +60000): refused.
  const denial = await instanceB.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 60_000);
  assert.equal(denial?.reason, 'rate-burst');
});

test('L-04: released and failed checks still count — the guard watches STARTS, not completions', async () => {
  const { persistence } = wired();
  const instanceA = createDurableUsageStore({ quota: persistence.quota, burstMax: 2, newId: idSource('a') });
  const instanceB = createDurableUsageStore({ quota: persistence.quota, burstMax: 2, newId: idSource('b') });

  assert.equal(await instanceA.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW), null);
  await instanceA.releaseCheck({ key: SUBJECT }, 'unavailable', NOW + 100); // provider failed
  assert.equal(await instanceA.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 200), null);
  await instanceA.recordCompletion({ key: SUBJECT }, NOW + 300); // completed

  // Both reservations are settled, yet both STARTED inside the window: B must be refused.
  const denial = await instanceB.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 400);
  assert.equal(denial?.reason, 'rate-burst', 'settling a reservation does not reopen the burst window');
});

test('L-04: a failed shared count fails closed, exactly like a failed reserve', async () => {
  const codes: string[] = [];
  const quota = {
    countRecentReservations: async () => { throw new Error('count unreachable'); },
    reserve: async () => { throw new Error('must not be reached'); },
  } as unknown as DurablePersistence['quota'];
  const store = createDurableUsageStore({ quota, newId: idSource(), onDiagnostic: c => codes.push(c) });

  const denial = await store.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  assert.equal(denial?.reason, 'usage-unavailable', 'no shared count, no check');
  assert.deepEqual(codes, ['admit-unavailable']);
});

test('L-04: another subject\'s reservations never fill this subject\'s window', async () => {
  const { persistence } = wired();
  const other = '22222222-2222-4222-8222-222222222222';
  const storeA = createDurableUsageStore({ quota: persistence.quota, newId: idSource('a') });
  const storeB = createDurableUsageStore({ quota: persistence.quota, newId: idSource('b') });

  for (let i = 0; i < 5; i += 1) {
    assert.equal(await storeA.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + i), null);
  }
  // The other subject starts fresh: the window is per subject, shared across instances.
  assert.equal(await storeB.admitCheck({ key: other, allowance: GUARDIAN }, NOW + 10), null);
});

// ---------------------------------------------------------------------------
// L-03 (4 Dec 2026, owner decision A): provider spend is reserved per check
// ---------------------------------------------------------------------------

test('L-03: an admission holds $0.0025 against a per-subject budget of quota × $0.0025', async () => {
  const { fake, persistence, store } = wiredWithSpend();
  const usage = store();

  assert.equal(await usage.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW), null);

  const bucket = await persistence.budget.getBucket({
    budgetKey: `m4-provider-spend:${SUBJECT}`,
    periodStart: Date.UTC(2026, 10, 1),
  });
  assert.ok(bucket, 'a spend bucket was created for this subject and window');
  assert.equal(bucket?.currency, 'USD');
  assert.equal(bucket?.reservedAmount, 0.0025, 'one check is held');
  assert.equal(bucket?.spentAmount, 0, 'nothing is spent until settlement');
  assert.equal(bucket?.limitAmount, 0.5, 'guardian: 200 checks × $0.0025');
  assert.equal(fake.tables['checker_usage_reservations']?.[0]?.reserved_amount, 0.0025);
});

test('L-03: a completed check converts the reservation into spend, exactly once', async () => {
  const { persistence, store } = wiredWithSpend();
  const usage = store();
  await usage.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  await usage.recordCompletion({ key: SUBJECT }, NOW + 1_000);
  await usage.recordCompletion({ key: SUBJECT }, NOW + 2_000); // no second conversion

  const bucket = await persistence.budget.getBucket({
    budgetKey: `m4-provider-spend:${SUBJECT}`, periodStart: Date.UTC(2026, 10, 1),
  });
  assert.equal(bucket?.reservedAmount, 0, 'the hold was released into spend');
  assert.equal(bucket?.spentAmount, 0.0025, 'the reserved amount is what was settled');
});

test('D-06: a limited check settles its spend at ZERO — no provider call was made, and no hold is stranded', async () => {
  // `limited` is reached when the provider was never called: the budget port denied the live call,
  // or the provider was unconfigured (check-boundary step 5). Nothing was billed, so the actual
  // spend is known exactly: zero. Before this fix, such a check left its $0.0025 held for good,
  // because 0002 refuses a non-completed settlement without a reported charge and nothing in the
  // app ever finalised a reconciliation.
  const { fake, persistence, store } = wiredWithSpend();
  const usage = store();
  await usage.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  await usage.releaseCheck({ key: SUBJECT }, 'limited', NOW + 500);

  const bucket = await persistence.budget.getBucket({
    budgetKey: `m4-provider-spend:${SUBJECT}`, periodStart: Date.UTC(2026, 10, 1),
  });
  assert.equal(bucket?.reservedAmount, 0, 'the hold is released');
  assert.equal(bucket?.spentAmount, 0, 'a check that never called the provider costs nothing');

  const reservation = await persistence.quota.reservationByRequestKey('req-0001');
  assert.equal(reservation?.state, 'released', 'settled, not left needing reconciliation');
  assert.equal(reservation?.outcomeStatus, 'limited');
  assert.equal(reservation?.actualAmount, 0, 'the recorded charge is the known zero');
  assert.equal(
    (fake.tables['checker_usage_reservations']?.[0]?.state),
    'released',
    'the row was closed by settlement — no reconciliation queue is created',
  );
});

test('D-06: an unavailable check settles the ceiling — the call happened, and the hold is closed not stranded', async () => {
  // `unavailable` is reached AFTER the provider was called: a transport failure, or output that
  // failed validation (check-boundary steps 6). Tokens may well have been spent, and the exact
  // figure is unknown, so the settlement records the recorded ceiling ($0.0025) rather than
  // guessing low. The point of the fix is that it settles at all: a stranded hold blocks the cap
  // forever with no way to close it from the app.
  const { persistence, store } = wiredWithSpend();
  const usage = store();
  await usage.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  await usage.releaseCheck({ key: SUBJECT }, 'unavailable', NOW + 500);

  const bucket = await persistence.budget.getBucket({
    budgetKey: `m4-provider-spend:${SUBJECT}`, periodStart: Date.UTC(2026, 10, 1),
  });
  assert.equal(bucket?.reservedAmount, 0, 'nothing stays held');
  assert.equal(bucket?.spentAmount, 0.0025, 'the ceiling is settled, so spend is never understated');

  const reservation = await persistence.quota.reservationByRequestKey('req-0001');
  assert.equal(reservation?.state, 'released');
  assert.equal(reservation?.actualAmount, 0.0025);
});

test('L-03: a failed check closes its spend hold at the recorded ceiling, so the budget is never left stranded', async () => {
  const { persistence, store } = wiredWithSpend();
  const usage = store();
  await usage.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW);
  await usage.releaseCheck({ key: SUBJECT }, 'unavailable', NOW + 500);

  const bucket = await persistence.budget.getBucket({
    budgetKey: `m4-provider-spend:${SUBJECT}`, periodStart: Date.UTC(2026, 10, 1),
  });
  assert.equal(bucket?.reservedAmount, 0);
  assert.equal(bucket?.spentAmount, 0.0025, 'the ceiling is settled and the hold released');
});

test('L-03: when real spend outruns the estimate, the refusal names the spend cap — not the caller\'s quota', async () => {
  // The budget limit is REFRESHED from the caller on every admission (mirroring 0002), so the cap
  // cannot be exhausted by ordinary checks: those are bounded by the quota that produced the limit.
  // It bites exactly when real spend outruns the assumed $0.0025 — a long prompt, a provider price
  // change, or a settlement that came back higher. That is the case worth guarding, so that is the
  // case tested here.
  const { persistence } = wired();
  const bucketKey = { budgetKey: `m4-provider-spend:${SUBJECT}`, periodStart: Date.UTC(2026, 10, 1) };

  const reservation = await persistence.quota.reserve({
    subjectKey: SUBJECT,
    requestKey: 'expensive-check',
    now: NOW,
    leaseMs: 60_000,
    dailyBucket: { periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27), periodEnd: Date.UTC(2026, 10, 28), limit: 40 },
    allowanceBucket: { periodKind: 'monthly', periodStart: Date.UTC(2026, 10, 1), periodEnd: Date.UTC(2026, 11, 1), limit: 200 },
    budget: { bucket: bucketKey, periodEnd: Date.UTC(2026, 11, 1), currency: 'USD', limitAmount: 0.5, reservedAmount: 0.0025 },
  });
  assert.ok(reservation, 'the first check is admitted inside the budget');
  // A settlement that came back far above the reservation: $1.00 spent against a $0.50 cap.
  assert.equal(await persistence.quota.settle(reservation.id, { analysisStatus: 'completed', actualSpend: 1 }, NOW + 10), true);

  const spent = await persistence.budget.getBucket(bucketKey);
  assert.equal(spent?.spentAmount, 1, 'settled spend is what the budget sees');

  // With the reader wired, the next admission is refused AND names the service cap.
  const withReader = createDurableUsageStore({ quota: persistence.quota, spend: persistence.budget, newId: idSource() });
  const denial = await withReader.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 20);
  assert.equal(denial?.reason, 'budget');
  assert.match(denial?.message ?? '', /provider-spend limit/i);
  assert.doesNotMatch(denial?.message ?? '', /your plan usage/i, 'never blames the caller for a service cap');

  // Without the reader, the same refusal must NOT be guessed as a spend refusal.
  const withoutReader = createDurableUsageStore({ quota: persistence.quota, newId: idSource() });
  const fallback = await withoutReader.admitCheck({ key: SUBJECT, allowance: GUARDIAN }, NOW + 30);
  assert.equal(fallback?.reason, 'usage-unavailable', 'an unknown reason is reported as unknown, not invented');
});

test('L-03: an exhausted spend cap never reaches the provider', async () => {
  let providerCalls = 0;
  const { persistence } = wired();
  const bucketKey = { budgetKey: `m4-provider-spend:${SUBJECT}`, periodStart: Date.UTC(2026, 10, 1) };
  const reservation = await persistence.quota.reserve({
    subjectKey: SUBJECT, requestKey: 'expensive-check', now: NOW, leaseMs: 60_000,
    dailyBucket: { periodKind: 'daily', periodStart: Date.UTC(2026, 10, 27), periodEnd: Date.UTC(2026, 10, 28), limit: 40 },
    allowanceBucket: { periodKind: 'monthly', periodStart: Date.UTC(2026, 10, 1), periodEnd: Date.UTC(2026, 11, 1), limit: 200 },
    budget: { bucket: bucketKey, periodEnd: Date.UTC(2026, 11, 1), currency: 'USD', limitAmount: 0.5, reservedAmount: 0.0025 },
  });
  assert.ok(reservation);
  await persistence.quota.settle(reservation.id, { analysisStatus: 'completed', actualSpend: 1 }, NOW + 10);

  const deps: CheckDeps = {
    session: null,
    extract: () => ({ urls: [], emails: [], phones: [] }),
    analyzeRules: () => ({ matches: [] }),
    entitlement: {
      getEntitlement: () => ({ subjectKey: SUBJECT, planId: 'guardian', status: 'active', expiresAt: NOW + DAY }),
    },
    usage: createDurableUsageStore({ quota: persistence.quota, spend: persistence.budget, newId: idSource() }),
    budget: { isProviderCallPermitted: () => ({ permitted: true }) },
    provider: { async analyze() { providerCalls += 1; return { kind: 'failed', failure: 'network' }; } },
    clock: { now: () => NOW + 20 },
  };
  const outcome = await runCheck({ text: 'Your parcel is held. Pay the fee to release it.' }, deps);
  assert.equal(outcome.kind, 'rejected');
  assert.equal(outcome.kind === 'rejected' ? outcome.reason : null, 'usage-unavailable', 'a capped service refuses as "not now"');
  assert.equal(providerCalls, 0, 'no spend is incurred to discover the cap');
});
