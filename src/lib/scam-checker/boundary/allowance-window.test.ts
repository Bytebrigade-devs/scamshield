/**
 * M4 — anchored monthly allowance window: the calendar edges that actually bite.
 *
 * These tests are arithmetic, not waiting: every instant is constructed explicitly in UTC so the suite
 * pins the exact boundary the gate and the page must agree on.
 *
 * Owner rule under test (1 December 2026): a plan activated on the 26th is valid until the 26th of the
 * next month, every month — including months shorter than the anchor day, and including the instant
 * exactly on the boundary (which belongs to the NEW window, because windows are `[start, end)`).
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonthsClamped, planStartWindow, wholeMonthsSince, windowDays } from './allowance-window.ts';

const iso = (ms: number) => new Date(ms).toISOString();

test('the owner example: activated on the 26th, valid until the 26th of the next month', () => {
  const anchor = Date.UTC(2026, 10, 26, 13, 58); // 26 Nov 2026 13:58Z
  const window = planStartWindow(anchor, Date.UTC(2026, 11, 1, 11, 11)); // 1 Dec
  assert.equal(iso(window.start), '2026-11-26T13:58:00.000Z');
  assert.equal(iso(window.end), '2026-12-26T13:58:00.000Z');
  assert.equal(windowDays(window), 30);

  // The next window opens exactly on the boundary; the boundary instant is the new window's.
  const next = planStartWindow(anchor, Date.UTC(2026, 11, 26, 13, 58));
  assert.equal(iso(next.start), '2026-12-26T13:58:00.000Z');
  assert.equal(iso(next.end), '2027-01-26T13:58:00.000Z');

  // One millisecond earlier is still the old window.
  const stillOld = planStartWindow(anchor, Date.UTC(2026, 11, 26, 13, 57, 59, 999));
  assert.equal(iso(stillOld.start), '2026-11-26T13:58:00.000Z');
});

test('a 31st anchor clamps into February and returns to the 31st afterwards', () => {
  const anchor = Date.UTC(2027, 0, 31, 9, 0); // 31 Jan 2027 09:00Z
  const feb = planStartWindow(anchor, Date.UTC(2027, 1, 10));
  assert.equal(iso(feb.start), '2027-01-31T09:00:00.000Z');
  assert.equal(iso(feb.end), '2027-02-28T09:00:00.000Z');

  const mar = planStartWindow(anchor, Date.UTC(2027, 1, 28, 9, 0)); // boundary instant
  assert.equal(iso(mar.start), '2027-02-28T09:00:00.000Z');
  assert.equal(iso(mar.end), '2027-03-31T09:00:00.000Z', 'the 31st comes back — clamping must not stick');
});

test('a leap year keeps 29 February', () => {
  const anchor = Date.UTC(2028, 0, 31, 0, 0); // 2028 is a leap year
  const feb = planStartWindow(anchor, Date.UTC(2028, 1, 15));
  assert.equal(iso(feb.end), '2028-02-29T00:00:00.000Z');
});

test('months step across a year boundary', () => {
  const anchor = Date.UTC(2026, 10, 26, 8, 0);
  const jan = planStartWindow(anchor, Date.UTC(2027, 0, 5));
  assert.equal(iso(jan.start), '2026-12-26T08:00:00.000Z');
  assert.equal(iso(jan.end), '2027-01-26T08:00:00.000Z');
  assert.equal(wholeMonthsSince(anchor, Date.UTC(2027, 0, 5)), 1);
});

test('before the anchor the first window is returned, never an inverted range', () => {
  const anchor = Date.UTC(2026, 11, 10, 12, 0);
  const window = planStartWindow(anchor, Date.UTC(2026, 11, 1));
  assert.ok(window.start < window.end);
  assert.equal(iso(window.start), '2026-12-10T12:00:00.000Z');
  assert.equal(wholeMonthsSince(anchor, Date.UTC(2026, 11, 1)), 0);
});

test('every instant lands in exactly one window, and consecutive windows abut', () => {
  const anchor = Date.UTC(2026, 0, 31, 15, 30);
  let cursor = anchor;
  for (let step = 0; step < 30; step += 1) {
    const window = planStartWindow(anchor, cursor);
    assert.ok(cursor >= window.start && cursor < window.end, `${iso(cursor)} must be inside its window`);
    const next = planStartWindow(anchor, window.end);
    assert.equal(next.start, window.end, 'windows must abut with no gap and no overlap');
    cursor = window.end;
  }
});

test('addMonthsClamped keeps the time of day and clamps only the day', () => {
  assert.equal(iso(addMonthsClamped(Date.UTC(2026, 0, 31, 23, 59, 59, 999), 1)), '2026-02-28T23:59:59.999Z');
  assert.equal(iso(addMonthsClamped(Date.UTC(2026, 0, 15, 6, 7, 8, 9), 1)), '2026-02-15T06:07:08.009Z');
  assert.equal(iso(addMonthsClamped(Date.UTC(2026, 11, 31, 0, 0), 2)), '2027-02-28T00:00:00.000Z');
});
