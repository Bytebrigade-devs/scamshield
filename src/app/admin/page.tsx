"use client";

import React, { useEffect, useState } from "react";
import { Download, ChevronDown } from "lucide-react";
import { useAdmin } from "@/lib/admin-store";
import {
  initialSignupsOverTime,
  initialScamChecksPerWeek,
} from "@/lib/seed-data";

import { downloadAdminCsv } from "@/lib/admin/download-admin-csv";
import { m5BackendMode } from "@/lib/m5-mode";

const useBackend = m5BackendMode;

type SubscriptionOverview = {
  activeSubscribers: number;
  activeSubscribersByPlan: { sentinel: number; guardian: number; aegis: number };
  mockMonthlyRevenueLkr: number;
  product?: { checker: { count: number } | null; billing: { count: number; totalLkr: number } | null };
};

type OverviewState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; data: SubscriptionOverview };

export default function AdminOverviewPage() {
  const { currentRole, exportCsvData, users, supportTickets } = useAdmin();
  const [timeRange, setTimeRange] = useState("Last 30 days");

  const days = Number(timeRange.split(" ")[1]);
  const [signups, setSignups] = useState<{ days: number; report: {
    signupCount: number; buckets: { startAt: string; count: number }[];
    statuses: Record<string, number>;
  } | null }>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [overview, setOverview] = useState<OverviewState>({ kind: "loading" });
  const [product, setProduct] = useState<{ days: number; data: SubscriptionOverview["product"] }>();
  const [operations, setOperations] = useState<{
    openSupportRequests: number; auditEventsToday: number;
  } | null>();

  useEffect(() => {
    if (!useBackend) return;
    const controller = new AbortController();
    async function loadOverview() {
      try {
        const response = await fetch("/api/admin/overview", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Overview request failed");
        const data: SubscriptionOverview = await response.json();
        if (!controller.signal.aborted) setOverview({ kind: "ready", data });
      } catch {
        if (!controller.signal.aborted) setOverview({ kind: "unavailable" });
      }
    }

    async function loadOperations() {
      try {
        const response = await fetch("/api/admin/monitoring", {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Operations request failed");
        const data = await response.json();
        if (!controller.signal.aborted) setOperations(data);
      } catch {
        if (!controller.signal.aborted) setOperations(null);
      }
    }

    void loadOverview();
    void loadOperations();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!useBackend) return;
    const controller = new AbortController();
    async function loadSignups() {
      try {
        const response = await fetch(`/api/admin/analytics?days=${days}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Signup count request failed");
        const data = await response.json();
        if (!controller.signal.aborted) setSignups({ days, report: data });
      } catch {
        if (!controller.signal.aborted) setSignups({ days, report: null });
      }
    }
    async function loadProduct() {
      try {
        const response = await fetch(`/api/admin/overview?days=${days}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Metrics unavailable");
        const data: SubscriptionOverview = await response.json();
        if (!controller.signal.aborted) setProduct({ days, data: data.product });
      } catch {
        if (!controller.signal.aborted) setProduct({ days, data: undefined });
      }
    }
    void loadSignups();
    void loadProduct();
    return () => controller.abort();
  }, [days]);

  const report = signups?.days === days ? signups.report : null;
  const signupMessage = signups?.days === days ? "Unavailable" : "Loading…";
  const dateLabel = new Intl.DateTimeFormat("en-LK", { day: "numeric", month: "short", timeZone: "Asia/Colombo" });
  const signupBars = useBackend ? (report?.buckets ?? []).map((bucket) => ({
    period: dateLabel.format(new Date(bucket.startAt)), signups: bucket.count,
  })) : initialSignupsOverTime;
  const barMax = useBackend ? Math.max(1, ...signupBars.map((bar) => bar.signups)) : 28;
  const statusBars: readonly (readonly [string, string, string, number])[] = [
    ["active", "Active", "bg-primary", 40], ["trialing", "Trialing", "bg-primary/75", 35],
    ["cancelled", "Cancelled", "bg-text-muted", 15], ["not_subscribed", "No plan yet", "bg-border-control", 30],
    ...(useBackend ? [["past_due", "Past due", "bg-warning", 0], ["suspended", "Suspended (plan)", "bg-danger", 0]] as const : []),
  ] as const;

  async function exportOverview() {
    if (!useBackend) return exportCsvData("Overview");
    setExporting(true);
    setExportError(await downloadAdminCsv(`/api/admin/analytics?days=${days}`, "scamshield-overview.csv"));
    setExporting(false);
  }

  const productMetrics = product?.days === days ? product.data : undefined;
  const summary = overview.kind === "ready" ? overview.data : null;
  const status = overview.kind === "loading" ? "Loading…" : "Unavailable";
  const integer = new Intl.NumberFormat("en-LK");
  const openTicketsCount = supportTickets.filter((t) => t.status !== "Resolved").length;
  const suspendedCount = users.filter((u) => u.status === "Suspended").length;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Overview</h1>
          <p className="text-sm text-text-muted mt-0.5">
            {useBackend
              ? "Signup, subscription, product and available operations counts read from the backend. Unsupported charts show unavailable."
              : "Synthetic data only. Last 30 days (Sep 21 to Oct 20, 2026)."}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value)}
              className="appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-9 text-sm font-medium text-text hover:bg-background focus:outline-none focus:border-primary"
            >
              <option>Last 7 days</option>
              <option>Last 30 days</option>
              <option>Last 90 days</option>
            </select>
            <ChevronDown className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <button
            onClick={exportOverview}
            disabled={exporting || (useBackend && !report)}
            className="inline-flex items-center gap-2 bg-surface border border-border-subtle hover:bg-background text-text rounded-lg px-3.5 py-2 text-sm font-medium transition shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            <Download className="w-4 h-4 text-text-muted" />
            <span>{exporting ? "Exporting…" : "Export CSV"}</span>
          </button>
        </div>
      </div>

      {exportError && <p role="alert" className="text-sm text-danger">{exportError}</p>}

      {/* 4 Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Signups */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">{useBackend ? "Registered customer accounts (staff excluded)" : "Signups"}</div>
          <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
            {useBackend
              ? (report ? integer.format(report.signupCount) : signupMessage)
              : "120"}
          </div>
          <div className="text-xs text-text-muted mt-1">
            {useBackend ? `Created in the last ${days} Sri Lanka calendar days` : "Synthetic total for the period"}
          </div>
        </div>

        {/* Card 2: Active subscribers */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Active subscribers</div>
          <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
            {useBackend ? (summary ? integer.format(summary.activeSubscribers) : status) : "40"}
          </div>
          <div className="text-xs text-text-muted mt-1">
            {useBackend
              ? (summary
                ? `Current paid plans · Guardian (${summary.activeSubscribersByPlan.guardian}), Sentinel (${summary.activeSubscribersByPlan.sentinel}), Aegis (${summary.activeSubscribersByPlan.aegis})`
                : "Current paid subscriptions")
              : "Across Guardian (25), Sentinel (10) and Aegis (5), simulated"}
          </div>
        </div>

        {/* Card 3: Mock revenue */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-text-muted">Mock revenue</div>
            {currentRole === "support" && (
              <span className="text-[10px] font-semibold text-text-muted bg-background border border-border-subtle px-1.5 py-0.5 rounded">
                View-only
              </span>
            )}
          </div>
          <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
            {useBackend ? (summary ? `LKR ${integer.format(summary.mockMonthlyRevenueLkr)}` : status) : "LKR 39,600"}
          </div>
          <div className="text-xs text-text-muted mt-1">
            {useBackend
              ? (productMetrics?.billing
                ? `Monthly list-price estimate. Recorded simulated payments for ${days} days: LKR ${integer.format(productMetrics.billing.totalLkr)} (${productMetrics.billing.count}).`
                : "Monthly list-price estimate. Simulated payment totals unavailable.")
              : "25 × 990 + 10 × 490 + 5 × 1,990, simulated"}
          </div>
        </div>

        {/* Card 4: Scam checks */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Scam checks</div>
          <div className="text-3xl font-bold text-text mt-2">{useBackend ? productMetrics?.checker?.count ?? (product?.days === days ? "Unavailable" : "Loading…") : 900}</div>
          <div className="text-xs text-text-muted mt-1">{useBackend ? `Retained checks in the last ${days} days` : "Counts only, never message text"}</div>
        </div>
      </div>

      {/* Middle Row: Signups over time & Signups by status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Signups over time chart */}
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <div>
            <h2 className="text-base font-bold text-text">Signups over time</h2>
            <p className="text-xs text-text-muted mt-0.5">{useBackend ? "Five-day periods; the last period may be shorter" : "Signups per 5–day period (total 120)"}</p>
          </div>

          <div className="mt-8 overflow-x-auto">
            {useBackend && !report && <p role="status" className="text-sm text-text-muted">{signupMessage}</p>}
            <div className="flex items-end justify-between gap-3 h-48 pt-6 pb-2 border-b border-border-subtle"
              style={useBackend ? { minWidth: signupBars.length * 42 } : undefined}>
              {signupBars.map((item) => {
                const heightPct = (item.signups / barMax) * 100;
                return (
                  <div key={item.period} className="flex-1 flex flex-col items-center gap-2 group">
                    <span className="text-xs font-semibold text-text group-hover:text-primary">
                      {item.signups}
                    </span>
                    <div className="w-full max-w-[56px] bg-background rounded-t-sm h-full flex items-end">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className="w-full bg-primary rounded-t-sm transition-all hover:bg-primary-hover"
                      ></div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between text-[11px] text-text-muted mt-2 px-1">
              {signupBars.map((item) => (
                <span key={item.period} className="truncate text-center">
                  {item.period}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Signups by status */}
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-bold text-text">Signups by status</h2>
              <span className="text-xs text-text-muted font-medium">{useBackend ? (report ? `Total ${report.signupCount}` : signupMessage) : "Total 120"}</span>
            </div>

            <div className="mt-7 space-y-5">
              {(!useBackend || report) && statusBars.map(([key, label, barClass, demoCount]) => {
                const count = useBackend ? report?.statuses[key] ?? 0 : demoCount;
                const total = useBackend ? report?.signupCount ?? 0 : 120;
                return (
                  <div key={key}>
                    <div className="flex justify-between text-sm font-medium mb-1.5">
                      <span className="text-text">{label}</span>
                      <span className="text-text font-semibold">{count}</span>
                    </div>
                    <div className="w-full bg-background h-3 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${barClass}`} style={{ width: `${total ? count / total * 100 : 0}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="text-xs text-text-muted pt-4 border-t border-border-subtle mt-4">
            {useBackend ? "Current subscription status of accounts created in the selected period." : "Aggregated counts only. Customer identities remain decoupled from analytics telemetry."}
          </div>
        </div>
      </div>

      {/* Bottom Row: Scam checks per week & Product health */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Scam checks per week */}
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <div>
            <h2 className="text-base font-bold text-text">Scam checks per week</h2>
            <p className="text-xs text-text-muted mt-0.5">
              {useBackend ? "Weekly buckets are not recorded by the backend." : "Usage counts from the checker (total 900)"}
            </p>
          </div>

          {useBackend ? (
            <div className="mt-8 rounded-lg border border-dashed border-border-subtle bg-background p-4">
              <p className="text-sm font-semibold text-text-muted">Unavailable</p>
              <p className="text-xs text-text-muted mt-1">
                The shared backend exposes retained check counts for the selected window ({productMetrics?.checker?.count ?? "Unavailable"}) but not weekly buckets. No weekly trend is shown.
              </p>
            </div>
          ) : (
            <div className="mt-8">
              <div className="flex items-end justify-between gap-4 h-44 pt-6 pb-2 border-b border-border-subtle">
                {initialScamChecksPerWeek.map((item) => {
                  const heightPct = (item.checks / 280) * 100;
                  return (
                    <div key={item.week} className="flex-1 flex flex-col items-center gap-2 group">
                      <span className="text-xs font-semibold text-text group-hover:text-primary">
                        {item.checks}
                      </span>
                      <div className="w-full max-w-[64px] bg-background rounded-t-sm h-full flex items-end">
                        <div
                          style={{ height: `${heightPct}%` }}
                          className="w-full bg-primary rounded-t-sm transition-all hover:bg-primary-hover"
                        ></div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[11px] text-text-muted mt-2 px-1">
                {initialScamChecksPerWeek.map((item) => (
                  <span key={item.week} className="truncate text-center">
                    {item.week}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Product health */}
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-text">Product health</h2>
            <p className="text-xs text-text-muted mt-0.5">{useBackend ? "Open requests now and audit events today (Sri Lanka time)." : "Last 7 days. Alert thresholds not set yet."}</p>

            <div className="mt-6 divide-y divide-border-subtle">
              <div className="py-3 flex items-center justify-between">
                <span className="text-sm text-text">Checker provider failures</span>
                <span className="text-sm font-semibold text-text">{useBackend ? "Unavailable" : "3"}</span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-sm text-text">Open support requests</span>
                <span className="text-sm font-semibold text-text">{useBackend ? (operations?.openSupportRequests ?? (operations === undefined ? "Loading…" : "Unavailable")) : openTicketsCount}</span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-sm text-text">Suspended accounts</span>
                <span className="text-sm font-semibold text-text">{useBackend ? "Unavailable" : suspendedCount}</span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-sm text-text">Audit log events today</span>
                <span className="text-sm font-semibold text-text">{useBackend ? (operations?.auditEventsToday ?? (operations === undefined ? "Loading…" : "Unavailable")) : 14}</span>
              </div>
            </div>
          </div>

          <div className="text-xs text-text-muted pt-3 border-t border-border-subtle mt-3">
            {useBackend
              ? "Checker and account-access monitoring require approved team data sources."
              : "Real-time status synced with operational telemetry and append-only audit trail."}
          </div>
        </div>
      </div>
    </div>
  );
}
