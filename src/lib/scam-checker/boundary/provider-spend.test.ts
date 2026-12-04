/**
 * L-03 — provider-spend reservation arithmetic (owner decision A, 4 December 2026).
 *
 * These are money numbers, so they are pinned rather than recomputed in passing: the reserved amount must stay above
 * the documented envelope cost, and the monthly limit must stay bounded by the plan's own quota.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROVIDER_COST_PER_CHECK_USD,
  SPEND_BUDGET_KEY_PREFIX,
  spendBudgetFor,
  monthlySpendLimitUsd,
} from './provider-spend.ts';

const SUBJECT = '11111111-1111-4111-8111-111111111111';
const START = Date.UTC(2026, 11, 1);
const END = Date.UTC(2027, 0, 1);

test('the approved reservation sits above the documented envelope cost, and is the recorded number', () => {
  assert.equal(PROVIDER_COST_PER_CHECK_USD, 0.0025);
  // recorded rates: $0.20 / 1M in, $1.20 / 1M out; envelope 3,000 in / 1,000 out
  const envelope = (3_000 / 1_000_000) * 0.2 + (1_000 / 1_000_000) * 1.2;
  assert.equal(Number(envelope.toFixed(6)), 0.0018);
  assert.ok(PROVIDER_COST_PER_CHECK_USD > envelope, 'a reservation must never under-hold the envelope');
  assert.ok(PROVIDER_COST_PER_CHECK_USD / envelope < 1.5, 'and must not over-hold by a wild margin');
});

test('the monthly limit is the plan quota at the approved price, per plan', () => {
  assert.equal(monthlySpendLimitUsd(60), 0.15); // sentinel / trial
  assert.equal(monthlySpendLimitUsd(200), 0.5); // guardian
  assert.equal(monthlySpendLimitUsd(600), 1.5); // aegis
  // The worst case for the current base (5 subscriptions at 600/month) stays inside the ≈USD 15 budget.
  assert.ok(monthlySpendLimitUsd(600)! * 5 < 15);
});

test('an unconfigurable quota returns null rather than an invented limit', () => {
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(monthlySpendLimitUsd(bad), null);
  }
});

test('the budget payload is per subject and per allowance window, in USD', () => {
  const budget = spendBudgetFor({ subjectKey: SUBJECT, periodStart: START, periodEnd: END, monthlyQuota: 200 });
  assert.ok(budget);
  assert.equal(budget.bucket.budgetKey, `${SPEND_BUDGET_KEY_PREFIX}${SUBJECT}`);
  assert.equal(budget.bucket.periodStart, START);
  assert.equal(budget.periodEnd, END);
  assert.equal(budget.currency, 'USD');
  assert.equal(budget.limitAmount, 0.5);
  assert.equal(budget.reservedAmount, PROVIDER_COST_PER_CHECK_USD);

  // A different subject or a different window is a different bucket: spend cannot leak between users or months.
  const other = spendBudgetFor({ subjectKey: '22222222-2222-4222-8222-222222222222', periodStart: START, periodEnd: END, monthlyQuota: 200 });
  assert.notEqual(other?.bucket.budgetKey, budget.bucket.budgetKey);
  const nextMonth = spendBudgetFor({ subjectKey: SUBJECT, periodStart: END, periodEnd: Date.UTC(2027, 1, 1), monthlyQuota: 200 });
  assert.notEqual(nextMonth?.bucket.periodStart, budget.bucket.periodStart);
});

test('invalid input yields no budget instead of a broken one', () => {
  assert.equal(spendBudgetFor({ subjectKey: '   ', periodStart: START, periodEnd: END, monthlyQuota: 200 }), null);
  assert.equal(spendBudgetFor({ subjectKey: SUBJECT, periodStart: Number.NaN, periodEnd: END, monthlyQuota: 200 }), null);
  assert.equal(spendBudgetFor({ subjectKey: SUBJECT, periodStart: END, periodEnd: START, monthlyQuota: 200 }), null);
  assert.equal(spendBudgetFor({ subjectKey: SUBJECT, periodStart: START, periodEnd: END, monthlyQuota: 0 }), null);
});

test('quotas that would not be exact in binary still produce an 8-decimal limit', () => {
  // numeric(20,8) is the column type; the value sent must already be at that precision so the
  // database stores what this module computed.
  for (const quota of [15, 60, 200, 600, 1_000]) {
    const limit = monthlySpendLimitUsd(quota);
    assert.ok(limit !== null);
    assert.equal(Math.round(limit * 1e8) / 1e8, limit);
  }
});
