/**
 * M4-14 digest view model tests: window boundaries, honest buckets, deterministic ranking,
 * retention truncation. Counts only — the model must never invent a trend or a safety claim.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigest, sriLankaDayStart, type DigestEntry } from './digest.ts';
import { DAY_MS } from '../boundary/history-store.ts';
import { CATEGORY_IDS } from '../boundary/taxonomy.ts';

const NOW = Date.parse('2026-12-04T12:00:00.000Z');
const entry = (offsetMs: number, verdictLabel = 'high risk', category = 'phishing'): DigestEntry => ({
  createdAt: NOW - offsetMs,
  verdictLabel,
  category,
});

test('window boundary: exactly at the lower edge is out, one ms inside is in, future is out', () => {
  const digest = buildDigest(
    [entry(7 * DAY_MS), entry(7 * DAY_MS - 1), entry(0), entry(-1)],
    NOW,
    7,
    90,
  );
  assert.equal(digest.total, 2);
  assert.equal(digest.windowStart, NOW - 7 * DAY_MS);
});

test('empty history: zero totals, all five categories present, no top category, no crash', () => {
  const digest = buildDigest([], NOW, 7, 90);
  assert.equal(digest.total, 0);
  assert.equal(digest.topCategory, null);
  assert.equal(digest.byCategory.length, 5);
  assert.deepEqual(digest.byCategory.map((c) => c.count), [0, 0, 0, 0, 0]);
  assert.deepEqual(digest.perDay.map((d) => d.count), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(digest.flagged + digest.cleared + digest.undetermined + digest.unlabelled, 0);
});

test('verdict buckets: undetermined and unlabelled are never counted as cleared', () => {
  const digest = buildDigest(
    [
      entry(1000, 'high risk'),
      entry(2000, 'suspicious'),
      entry(3000, 'potentially suspicious'),
      entry(4000, 'no obvious indicators'),
      entry(5000, 'undetermined'),
      entry(6000, 'not-a-label'),
    ],
    NOW,
    7,
    90,
  );
  assert.equal(digest.total, 6);
  assert.equal(digest.flagged, 3);
  assert.equal(digest.cleared, 1);
  assert.equal(digest.undetermined, 1);
  assert.equal(digest.unlabelled, 1);
});

test('category ranking: count descending, ties in CATEGORY_IDS order, unknown categories normalise', () => {
  const digest = buildDigest(
    [
      entry(1000, 'high risk', 'romance_scam'),
      entry(2000, 'high risk', 'phishing'),
      entry(3000, 'high risk', 'not-a-category'),
    ],
    NOW,
    7,
    90,
  );
  assert.deepEqual(digest.byCategory.map((c) => c.id), ['phishing', 'romance_scam', 'unknown_other', 'fake_invoice', 'prize_lottery_scam']);
  assert.deepEqual(digest.byCategory.map((c) => c.count), [1, 1, 1, 0, 0]);
  assert.equal(digest.topCategory, 'phishing');
});

test('top category is suppressed when "Not classified" leads, and when nothing is classified', () => {
  const unclassifiedLeads = buildDigest(
    [entry(1000, 'undetermined', 'unknown_other'), entry(2000, 'undetermined', 'unknown_other'), entry(3000, 'high risk', 'phishing')],
    NOW,
    7,
    90,
  );
  assert.equal(unclassifiedLeads.topCategory, null);
  assert.equal(unclassifiedLeads.byCategory[0].id, 'unknown_other');
  assert.equal(unclassifiedLeads.byCategory[0].count, 2);

  const tieGoesToNamed = buildDigest(
    [entry(1000, 'undetermined', 'unknown_other'), entry(2000, 'high risk', 'phishing')],
    NOW,
    7,
    90,
  );
  assert.equal(tieGoesToNamed.topCategory, 'phishing');
});

test('30-day window admits older rows the 7-day window excludes', () => {
  const rows = [entry(8 * DAY_MS), entry(29 * DAY_MS), entry(31 * DAY_MS)];
  assert.equal(buildDigest(rows, NOW, 7, 180).total, 0);
  assert.equal(buildDigest(rows, NOW, 30, 180).total, 2);
});

test('retention is echoed for the honest line, and no false truncation claim is made at equality', () => {
  // Retention (30/90/180) is never shorter than the largest window (30); at equality the window and
  // retention cover the same open interval, so a 30-day view on a 30-day plan is complete, not truncated.
  assert.equal(buildDigest([], NOW, 30, 30).retentionDays, 30);
  assert.equal(buildDigest([], NOW, 7, 30).retentionDays, 30);
  assert.equal(buildDigest([], NOW, 30, 90).retentionDays, 90);
  assert.equal(buildDigest([], NOW, 30, null).retentionDays, null);
});

test('per-day strip: seven Sri Lanka-day buckets ending today, older in-window rows do not inflate it', () => {
  const todayStart = sriLankaDayStart(NOW);
  const digest = buildDigest(
    [
      { createdAt: todayStart + 3_600_000, verdictLabel: 'high risk', category: 'phishing' },
      { createdAt: todayStart - DAY_MS + 1000, verdictLabel: 'high risk', category: 'phishing' },
      { createdAt: todayStart - 6 * DAY_MS + 1000, verdictLabel: 'high risk', category: 'phishing' },
      entry(20 * DAY_MS), // in the 30-day window, outside the strip
    ],
    NOW,
    30,
    90,
  );
  assert.equal(digest.perDay.length, 7);
  assert.equal(digest.perDay[0].dayStart, todayStart - 6 * DAY_MS);
  assert.equal(digest.perDay[6].dayStart, todayStart);
  assert.deepEqual(digest.perDay.map((d) => d.count), [1, 0, 0, 0, 0, 1, 1]);
  assert.equal(digest.total, 4);
});

test('day buckets are Sri Lanka days, not UTC days (D-14h): 18:30 UTC is midnight locally', () => {
  // Asia/Colombo is a fixed UTC+05:30, so a Sri Lanka day starts at 18:30 UTC the day before.
  const lateLocal = Date.parse('2026-12-04T18:29:00.000Z'); // 23:59 SLST, 4 Dec
  const midnightLocal = Date.parse('2026-12-04T18:30:00.000Z'); // 00:00 SLST, 5 Dec
  assert.equal(sriLankaDayStart(lateLocal), Date.parse('2026-12-03T18:30:00.000Z'));
  assert.equal(sriLankaDayStart(midnightLocal), Date.parse('2026-12-04T18:30:00.000Z'));
  // The UTC bucket is what this replaced: it disagreed with the reader's calendar by a day here.
  assert.notEqual(sriLankaDayStart(lateLocal), Math.floor(lateLocal / DAY_MS) * DAY_MS);

  const row: DigestEntry = { createdAt: lateLocal, verdictLabel: 'high risk', category: 'phishing' };
  // At 23:59 SLST the check is today's (the last bar)…
  assert.deepEqual(buildDigest([row], lateLocal, 7, 90).perDay.map((d) => d.count), [0, 0, 0, 0, 0, 0, 1]);
  // …and one minute later it is yesterday's bar, because the LOCAL day rolled over, not the UTC one.
  assert.deepEqual(buildDigest([row], midnightLocal, 7, 90).perDay.map((d) => d.count), [0, 0, 0, 0, 0, 1, 0]);
});

test('the model is deterministic and does not mutate its input', () => {
  const rows = [entry(1000, 'suspicious', 'fake_invoice'), entry(2000, 'high risk', 'phishing')];
  const frozen = JSON.stringify(rows);
  const a = buildDigest(rows, NOW, 7, 90);
  const b = buildDigest(rows, NOW, 7, 90);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(rows), frozen);
  assert.deepEqual(a.byCategory.map((c) => c.id).slice(0, 2), ['phishing', 'fake_invoice']);
  assert.ok(CATEGORY_IDS.every((id) => a.byCategory.some((c) => c.id === id)));
});
