/**
 * M2 — the two authentication emails: greeting, escaping and the facts that must survive.
 *
 * The greeting is body-only, uses the account's full display name (first + last), and falls back to
 * "Hi there," whenever a name is missing. These tests pin the four things that would actually hurt:
 *
 * 1. a name is escaped in the HTML part (a template that trusts its caller is one refactor away
 *    from injecting markup into a mail);
 * 2. the reset code still appears exactly once in the plain-text part — a greeting that swallowed a
 *    digit would be a real outage;
 * 3. the subject lines do not change, so deliverability and forwarding are unaffected;
 * 4. an absent, blank, non-string or oversized name all fall back instead of printing "Hi ,".
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmationEmail, recoveryEmail } from './auth-email-templates.ts';

const LINK = 'https://example.supabase.co/auth/v1/verify?token=abc&type=signup';
const CODE = '12345678';

test('a known name greets the person, in both parts of the mail', () => {
  const mail = confirmationEmail(LINK, '5 minutes', 'Ada');
  assert.match(mail.text, /^Hi Ada,\n\nWelcome to ScamShield\./);
  assert.match(mail.html, /Hi Ada,/);
  assert.match(mail.html, /Welcome to ScamShield\./);
});

test('a full name greets the person with both parts, in both parts of the mail', () => {
  const mail = confirmationEmail(LINK, '5 minutes', 'Lahiru Achintha');
  assert.match(mail.text, /^Hi Lahiru Achintha,\n\nWelcome to ScamShield\./);
  assert.match(mail.html, /Hi Lahiru Achintha,/);
  assert.doesNotMatch(mail.html, /Hi Lahiru,/);
});

test('line breaks and zero-width characters cannot break the greeting', () => {
  const mail = recoveryEmail(CODE, '5 minutes', 'Ada\r\nBcc: victim@example.test\u200B');
  assert.equal(mail.text.split('\n')[0], 'Hi Ada Bcc: victim@example.test,');
  assert.doesNotMatch(mail.html, /\r|\nBcc:/);
});

test('no name falls back to "Hi there," — never "Hi ,"', () => {
  for (const name of [undefined, null, '', '   ']) {
    const mail = confirmationEmail(LINK, '5 minutes', name as string | null | undefined);
    assert.match(mail.text, /^Hi there,/);
    assert.match(mail.html, /Hi there,/);
    assert.doesNotMatch(mail.text, /Hi ,/);
    assert.doesNotMatch(mail.html, /Hi ,/);
  }
});

test('a name that looks like markup is escaped in the HTML part', () => {
  const mail = confirmationEmail(LINK, '5 minutes', '<script>alert(1)</script>');
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.html, /&lt;script&gt;/);
});

test('an oversized name is capped rather than pasted whole', () => {
  const mail = confirmationEmail(LINK, '5 minutes', 'A'.repeat(500));
  assert.ok(mail.text.split('\n')[0].length <= 46, 'the greeting line stays short');
});

test('the reset code survives the greeting, exactly once in the text part', () => {
  const mail = recoveryEmail(CODE, '5 minutes', 'Ada');
  assert.match(mail.text, /^Hi Ada,\n\nYour ScamShield password reset code is 12345678\./);
  assert.equal(mail.text.split(CODE).length - 1, 1, 'the code appears once in the text body');
  assert.equal(mail.html.split(CODE).length - 1, 1, 'the code appears once in the HTML body');
});

test('a reset code is escaped like any other value', () => {
  const mail = recoveryEmail('<b>123</b>', '5 minutes');
  assert.doesNotMatch(mail.html, /<b>123<\/b>/);
  assert.match(mail.html, /&lt;b&gt;123&lt;\/b&gt;/);
});

test('subject lines are unchanged by the greeting', () => {
  assert.equal(confirmationEmail(LINK, '5 minutes', 'Ada').subject, 'Confirm your ScamShield account');
  assert.equal(recoveryEmail(CODE, '5 minutes', 'Ada').subject, 'Your ScamShield password reset code');
});

test('the facts of each mail are still stated', () => {
  const confirmation = confirmationEmail(LINK, '5 minutes', 'Ada');
  assert.ok(confirmation.text.includes(LINK), 'the text part carries the link');
  assert.ok(confirmation.text.includes('expires in 5 minutes'));

  const recovery = recoveryEmail(CODE, '5 minutes', 'Ada');
  assert.ok(recovery.text.includes('expires in 5 minutes'));
  assert.ok(recovery.text.includes('If you did not ask to reset your password'));
});
