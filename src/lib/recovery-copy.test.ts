/**
 * M2 — the reset screen's delivery sentence.
 *
 * These tests exist because the sentence is a claim about an email, and the failure they prevent is
 * specific: on 2 December 2026 Resend refused an address (403, L-09), the screen fell back to
 * Supabase's mailer — which answers success while delivering nothing when SMTP is unconfigured — and
 * the person was told to expect a code that never came.
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoveryDeliveryNotice } from './recovery-copy.ts';

test('the Supabase fallback is described as a link from a backup mailer, with the checks to make', () => {
  const notice = recoveryDeliveryNotice('supabase')!;
  assert.match(notice, /link/i);
  assert.match(notice, /spam/i);
  assert.match(notice, /may not be configured/i, 'the silent-failure case must be named, not hidden');
  assert.doesNotMatch(notice, /code/i, 'the fallback sends a link, never a code');
});

test('the development outbox says plainly that nothing was emailed', () => {
  const notice = recoveryDeliveryNotice('outbox')!;
  assert.match(notice, /nothing was emailed/i);
  assert.match(notice, /dev-outbox/);
});

test('the primary sender adds no delivery caveat — the code screen already states the window', () => {
  assert.equal(recoveryDeliveryNotice('m2'), null);
});

test('an unknown channel says nothing rather than inventing a claim', () => {
  assert.equal(recoveryDeliveryNotice('nonsense' as never), null);
});
