/**
 * M4 — the account page's allowance sentence.
 *
 * Pins the defect D3 wording: after the monthly window moved to the plan's activation date
 * (1 Dec 2026), a paid plan must not be told its allowance "starts with your first check".
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowanceWindowNote } from './usage-copy.ts';

test('a paid plan is told the window runs from the plan start, never from the first check', () => {
  const note = allowanceWindowNote({ trialTotalChecks: null });
  assert.equal(note.includes('first check'), false, 'the paid window does not start at the first check');
  assert.match(note, /plan started/i);
  assert.match(note, /resets/i);
});

test('a trial gets no monthly-allowance sentence at all', () => {
  assert.equal(allowanceWindowNote({ trialTotalChecks: 15 }), '');
});

test('no limits (no active plan) produces no sentence rather than a guess', () => {
  assert.equal(allowanceWindowNote(null), '');
  assert.equal(allowanceWindowNote(undefined), '');
});
