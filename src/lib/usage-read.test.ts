/**
 * M4 — the numbers the account page prints, and the window they belong to.
 *
 * The page may only show what the gate itself counted: `completedCount` is usage, `reservedCount` is a
 * check in flight, and a bucket whose window has ended reads as zero for the new window. These tests
 * pin that, plus the anchored-window case (owner instruction, 1 Dec 2026): before the first check of a
 * plan month there is no bucket, and the page must still say when the window resets.
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowanceUsage, windowUsage } from './usage-read.ts';
import type { QuotaBucket } from './scam-checker/boundary/persistence-port.ts';

const NOW = Date.UTC(2026, 11, 1, 11, 11); // 1 Dec 2026
const MONTH_START = Date.UTC(2026, 11, 1);
const MONTH_END = Date.UTC(2027, 0, 1);

function bucket(overrides: Partial<QuotaBucket> = {}): QuotaBucket {
  return {
    id: 'b1',
    subjectKey: 'u',
    periodKind: 'monthly',
    periodStart: MONTH_START,
    periodEnd: MONTH_END,
    limitCount: 600,
    completedCount: 0,
    reservedCount: 0,
    updatedAt: NOW,
    ...overrides,
  } as QuotaBucket;
}

test('a live bucket reports its own counters; remaining subtracts in-flight checks', () => {
  const usage = windowUsage(bucket({ completedCount: 4, reservedCount: 1 }), 600, NOW);
  assert.equal(usage.used, 4);
  assert.equal(usage.inProgress, 1);
  assert.equal(usage.limit, 600);
  assert.equal(usage.remaining, 595, 'the gate will refuse on completed + reserved, so the page must too');
  assert.equal(usage.resetsAt, '2027-01-01T00:00:00.000Z');
});

test('an ended window reads as zero for the new one — yesterday is never today', () => {
  const ended = windowUsage(bucket({ periodEnd: Date.UTC(2026, 10, 1), completedCount: 28 }), 600, NOW);
  assert.equal(ended.used, 0);
  assert.equal(ended.remaining, 600);
  assert.equal(ended.resetsAt, null);
});

test('an anchored window with no bucket yet still reports when it resets', () => {
  const windowEnd = Date.UTC(2026, 11, 26, 13, 58);
  const usage = allowanceUsage(null, null, { monthlyChecks: 600, trialTotalChecks: null }, NOW, windowEnd);
  assert.equal(usage.kind, 'monthly');
  assert.equal(usage.usage.used, 0);
  assert.equal(usage.usage.limit, 600);
  assert.equal(usage.usage.resetsAt, '2026-12-26T13:58:00.000Z');
});

test('a trial reads its own bucket and ceiling, never the paid window', () => {
  const usage = allowanceUsage(
    bucket({ periodKind: 'trial', completedCount: 3, limitCount: 15 }),
    null,
    { monthlyChecks: 15, trialTotalChecks: 15 },
    NOW,
    Date.UTC(2026, 11, 26),
  );
  assert.equal(usage.kind, 'trial');
  assert.equal(usage.usage.used, 3);
  assert.equal(usage.usage.limit, 15);
  assert.equal(usage.usage.resetsAt, '2027-01-01T00:00:00.000Z', 'the bucket window wins over the plan window');
});

test('no plan → no invented numbers', () => {
  const usage = allowanceUsage(null, null, null, NOW, Date.UTC(2026, 11, 26));
  assert.equal(usage.kind, null);
  assert.equal(usage.usage.limit, null);
  assert.equal(usage.usage.remaining, null);
  assert.equal(usage.usage.resetsAt, null);
});
