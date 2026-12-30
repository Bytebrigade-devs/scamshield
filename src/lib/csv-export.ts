import type {
  AdminUser,
  AuditLogEntry,
  FunnelMetric,
  OverviewMetrics,
  ReferralStat,
  ScamCategoryStat,
} from "./types/admin.ts";

/**
 * Escapes any value for RFC-4180 compliant CSV output.
 * Wraps values in double quotes and escapes existing double quotes with `""`.
 * Null/undefined are exported as a quoted empty field (`""`), deliberately
 * indistinguishable from an empty string: consumers read "no value" either way.
 */
export function escapeCsvField(val: unknown): string {
  if (val === null || val === undefined) return '""';
  const str = String(val);
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Generates CSV export for user directory (FR-M5-07 / FR-M5-09).
 */
export function generateUsersCsv(users: AdminUser[]): string {
  const headers = [
    "ID",
    "Name",
    "Email",
    "Plan",
    "Status",
    "Checks Count",
    "Vault Count",
    "Monthly Billing (LKR)",
    "Joined Date",
    "Renewal",
  ];

  const rows = users.map((u) => [
    escapeCsvField(u.id),
    escapeCsvField(u.name),
    escapeCsvField(u.email),
    escapeCsvField(u.plan),
    escapeCsvField(u.status),
    escapeCsvField(u.checksCount),
    escapeCsvField(u.vaultCount),
    escapeCsvField(u.billingAmount),
    escapeCsvField(u.joined),
    escapeCsvField(u.renewal),
  ].join(","));

  return [headers.map(escapeCsvField).join(","), ...rows].join("\n");
}

/**
 * Generates CSV export for Executive Overview metrics and signups trend (FR-M5-07 / FR-M5-14).
 */
export function generateOverviewCsv(
  metrics: OverviewMetrics,
  signupsTrend: Array<{ period: string; signups: number }>
): string {
  const metricRows = [
    ["Metric", "Value", "Context"],
    ["Total Registered Signups", metrics.totalSignups, `+${metrics.signupsGrowthPct}% vs prev period`],
    ["Active Paid Subscribers", metrics.activePaidSubscribers, "Active across Sentinel, Guardian, Aegis"],
    ["Mock Monthly Recurring Revenue (LKR)", metrics.mockRevenueLKR, `+${metrics.revenueGrowthPct}% growth (simulated)`],
    ["AI Scam Checks Processed", metrics.scamChecks, "Canonical X-13 telemetry"],
    ["Open Support Tickets", metrics.openSupportCount, "Needs staff attention"],
    ["Suspended Accounts", metrics.suspendedCount, "Safety enforcement"],
    ["Total Vault Entries Count", metrics.totalVaultEntriesCount, "System-wide adoption metric (Zero Raw-Content)"],
  ].map((row) => row.map(escapeCsvField).join(","));

  const trendHeader = "\n" + ["Signups Trend Period", "Signups Count"].map(escapeCsvField).join(",");
  const trendRows = signupsTrend.map((t) => [escapeCsvField(t.period), escapeCsvField(t.signups)].join(","));

  return [...metricRows, trendHeader, ...trendRows].join("\n");
}

/**
 * Generates CSV export for Platform Analytics (Funnel, X-13 threat categories, referrals) (FR-M5-07 / FR-M5-03..08).
 */
export function generateAnalyticsCsv(
  threatStats: ScamCategoryStat[],
  funnel: FunnelMetric[],
  referrals: ReferralStat[]
): string {
  const lines: string[] = [];

  // Section 1: AI Threat Category Distribution (X-13)
  lines.push(["Section", "X-13 Threat Code", "Display Name", "Scans Count", "Percentage", "Flagged High Risk"].map(escapeCsvField).join(","));
  threatStats.forEach((t) => {
    lines.push([
      escapeCsvField("AI Threat Telemetry"),
      escapeCsvField(t.code),
      escapeCsvField(t.category),
      escapeCsvField(t.count),
      escapeCsvField(`${t.percentage}%`),
      escapeCsvField(t.flaggedHighRisk),
    ].join(","));
  });

  // Section 2: Funnel Conversion Drop-off
  lines.push("");
  lines.push(["Section", "Funnel Step", "Description", "Visitors / Users", "% of Initial Traffic", "Stage Drop-off %"].map(escapeCsvField).join(","));
  funnel.forEach((f) => {
    lines.push([
      escapeCsvField("Marketing Funnel"),
      escapeCsvField(f.step),
      escapeCsvField(f.description),
      escapeCsvField(f.count),
      escapeCsvField(`${f.pctOfTotal}%`),
      escapeCsvField(f.dropOffPct !== undefined ? `${f.dropOffPct}%` : "Baseline"),
    ].join(","));
  });

  // Section 3: Referral & Campaign Performance
  lines.push("");
  lines.push(["Section", "Source / Campaign", "Visits", "Signups", "Conversion Rate"].map(escapeCsvField).join(","));
  referrals.forEach((r) => {
    lines.push([
      escapeCsvField("Referral Attribution"),
      escapeCsvField(r.source),
      escapeCsvField(r.visits ?? "-"),
      escapeCsvField(r.signups),
      escapeCsvField(r.conversionPct !== undefined ? `${r.conversionPct}%` : "-"),
    ].join(","));
  });

  return lines.join("\n");
}

/**
 * Generates CSV export for Append-Only Audit Logs (FR-M5-07 / FR-M5-11).
 */
export function generateAuditCsv(auditLogs: AuditLogEntry[]): string {
  const headers = ["ID", "Time", "Administrator", "Action Code", "Target Identifier", "Result", "Reason / Justification"];
  const rows = auditLogs.map((l) => [
    escapeCsvField(l.id),
    escapeCsvField(l.time),
    escapeCsvField(l.admin),
    escapeCsvField(l.action),
    escapeCsvField(l.target),
    escapeCsvField(l.result),
    escapeCsvField(l.reason),
  ].join(","));

  return [headers.map(escapeCsvField).join(","), ...rows].join("\n");
}

/** Serializes allowlisted server-export columns using CRLF and spreadsheet formula protection. */
export function generateAdminCsv(headers: string[], rows: (string | null)[][]) {
  const safeField = (value: string | null) =>
    escapeCsvField(value !== null && (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value)) ? `'${value}` : value);
  return [headers, ...rows].map((row) => row.map(safeField).join(",")).join("\r\n");
}
