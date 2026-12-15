import { test } from "node:test";
import assert from "node:assert/strict";
import {
  escapeCsvField,
  generateUsersCsv,
  generateOverviewCsv,
  generateAnalyticsCsv,
  generateAuditCsv,
} from "../src/lib/csv-export.ts";
import {
  initialUsers,
  initialOverviewMetrics,
  initialSignupsOverTime,
  initialScamCategories,
  initialFunnelMetrics,
  initialReferralPerformance,
  initialAuditLogs,
} from "../src/lib/seed-data.ts";

test("CSV export: escapeCsvField handles quotes, commas, nulls and newlines correctly", () => {
  assert.equal(escapeCsvField(null), '""');
  assert.equal(escapeCsvField(undefined), '""');
  assert.equal(escapeCsvField("Simple text"), '"Simple text"');
  assert.equal(escapeCsvField('Text with "quotes" inside'), '"Text with ""quotes"" inside"');
  assert.equal(escapeCsvField("Text, with, commas"), '"Text, with, commas"');
  assert.equal(escapeCsvField("Multi\nline\ntext"), '"Multi\nline\ntext"');
  assert.equal(escapeCsvField(990), '"990"');
});

test("CSV export: generateUsersCsv exports all users with accurate headers and escaping", () => {
  const csv = generateUsersCsv(initialUsers);
  assert.ok(csv.startsWith('"ID","Name","Email","Plan","Status","Checks Count","Vault Count","Monthly Billing (LKR)","Joined Date","Renewal"'));
  const lines = csv.split("\n");
  // Header + all initial users
  assert.equal(lines.length, initialUsers.length + 1);
  assert.ok(csv.includes('"Nimal P."'));
  assert.ok(csv.includes('"Guardian"'));
  assert.ok(csv.includes('"Aegis"'));
  assert.ok(csv.includes('"1990"'));
});

test("CSV export: generateOverviewCsv exports business metrics and signups trend", () => {
  const csv = generateOverviewCsv(initialOverviewMetrics, initialSignupsOverTime);
  assert.ok(csv.includes('"Total Registered Signups","120"'));
  assert.ok(csv.includes('"Mock Monthly Recurring Revenue (LKR)","39600"'));
  assert.ok(csv.includes('"Signups Trend Period","Signups Count"'));
  assert.ok(csv.includes('"Sep 21–25","14"'));
});

test("CSV export: generateAnalyticsCsv exports X-13 threat categories, funnel, and referrals", () => {
  const csv = generateAnalyticsCsv(initialScamCategories, initialFunnelMetrics, initialReferralPerformance);
  assert.ok(csv.includes('"phishing"'));
  assert.ok(csv.includes('"prize_lottery_scam"'));
  assert.ok(csv.includes('"fake_invoice"'));
  assert.ok(csv.includes('"unknown_other"'));
  assert.ok(csv.includes('"Marketing Funnel"'));
  assert.ok(csv.includes('"Referral Attribution"'));
});

test("CSV export: generateAuditCsv exports append-only audit trail", () => {
  const csv = generateAuditCsv(initialAuditLogs);
  assert.ok(csv.startsWith('"ID","Time","Administrator","Action Code","Target Identifier","Result","Reason / Justification"'));
  assert.ok(csv.includes('"Suspended account"'));
  assert.ok(csv.includes('"Super admin"'));
});
