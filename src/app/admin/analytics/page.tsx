"use client";

import React, { useEffect, useState } from "react";
import { Download, ChevronDown } from "lucide-react";
import { useAdmin } from "@/lib/admin-store";
import { adminBackendMode } from "@/lib/admin/use-admin-page";
import { downloadAdminCsv } from "@/lib/admin/download-admin-csv";
import {
  initialFunnelMetrics,
  initialTrialChanges,
  initialSignupCohorts,
  initialReferralPerformance,
} from "@/lib/seed-data";

type SignupReport = {
  signupCount: number;
  asOf: string;
  buckets: { startAt: string; endAt: string; count: number }[];
  statuses: Record<string, number>;
  days: number;
};

const statusLabels: Record<string, string> = {
  active: "Active",
  trialing: "Trialing",
  cancelled: "Cancelled",
  suspended: "Suspended",
  past_due: "Past due",
  not_subscribed: "No plan yet",
};

const statusOrder = ["active", "trialing", "not_subscribed", "past_due", "cancelled", "suspended"];

const integer = new Intl.NumberFormat("en-LK");

export default function AdminAnalyticsPage() {
  const { exportCsvData } = useAdmin();
  const [activeRange, setActiveRange] = useState("30 days");
  const [planFilter, setPlanFilter] = useState("All");
  const [result, setResult] = useState<{ days: number; report: SignupReport | null }>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const days = Number(activeRange.split(" ")[0]);
  const supportedDays = Number.isSafeInteger(days) && [7, 30, 90].includes(days);
  const current = result?.days === days ? result : undefined;
  const report = current?.report ?? null;
  const loading = adminBackendMode && current === undefined;

  useEffect(() => {
    if (!adminBackendMode || !supportedDays) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/admin/analytics?days=${days}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Analytics request failed");
        const data: SignupReport = await response.json();
        if (!controller.signal.aborted) setResult({ days, report: data });
      } catch {
        if (!controller.signal.aborted) setResult({ days, report: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [days, supportedDays]);

  async function handleExport() {
    if (!adminBackendMode) {
      exportCsvData("Analytics");
      return;
    }
    setExporting(true);
    setExportError(null);
    setExportError(await downloadAdminCsv(`/api/admin/analytics?days=${days}`, "scamshield-overview.csv"));
    setExporting(false);
  }

  const asOfLabel = report
    ? new Date(report.asOf).toLocaleString("en-LK", { timeZone: "Asia/Colombo" })
    : null;
  const statusEntries = report
    ? [...statusOrder, ...Object.keys(report.statuses).filter((key) => !statusOrder.includes(key))]
        .filter((key) => Object.prototype.hasOwnProperty.call(report.statuses, key))
        .map((key) => [key, report.statuses[key]] as const)
    : [];
  const bucketLabel = new Intl.DateTimeFormat("en-LK", { day: "numeric", month: "short", timeZone: "Asia/Colombo" });
  const unavailableText = loading ? "Loading..." : "Unavailable";

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Analytics</h1>
          <p className="text-sm text-text-muted mt-0.5">
            {adminBackendMode
              ? `Signup counts and current subscription status read from the backend. Funnel, churn, cohort and referral metrics are unavailable.${asOfLabel ? ` As of ${asOfLabel} (Sri Lanka).` : ""}`
              : "Conversion, churn, funnel drop-off and referrals. Synthetic data only. Last 30 days."}
          </p>
        </div>

        <button
          onClick={handleExport}
          disabled={exporting || (adminBackendMode && !supportedDays)}
          className="inline-flex items-center gap-2 bg-surface border border-border-subtle hover:bg-background text-text rounded-lg px-3.5 py-2 text-sm font-medium transition shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text self-start sm:self-auto"
        >
          <Download className="w-4 h-4 text-text-muted" />
          <span>{exporting ? "Exporting..." : "Export CSV"}</span>
        </button>
      </div>

      {exportError && <p role="alert" className="text-sm text-danger">{exportError}</p>}

      {/* Filter Controls Row */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Time Pills */}
        <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-1 shadow-sm">
          {["7 days", "30 days", "90 days", ...(adminBackendMode ? [] : ["Custom"])].map((range) => (
            <button
              key={range}
              onClick={() => setActiveRange(range)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                activeRange === range
                  ? "bg-primary text-on-primary shadow-sm"
                  : "text-text-muted hover:text-text hover:bg-background"
              }`}
            >
              {range}
            </button>
          ))}
        </div>

        {!adminBackendMode && (
          <>
            {/* Plan Filter Dropdown */}
            <div className="relative">
              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value)}
                className="appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-1.5 pr-8 text-xs font-medium text-text focus:outline-none focus:border-primary shadow-sm"
              >
                <option value="All">Plan: All</option>
                <option value="Guardian">Guardian</option>
                <option value="Sentinel">Sentinel</option>
                <option value="Aegis">Aegis</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Compare Dropdown */}
            <div className="relative">
              <select
                defaultValue="previous"
                className="appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-1.5 pr-8 text-xs font-medium text-text focus:outline-none focus:border-primary shadow-sm"
              >
                <option value="previous">Compare: previous period</option>
                <option value="year">Compare: same period last year</option>
                <option value="none">No comparison</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </>
        )}
      </div>

      {adminBackendMode ? (
        <>
          {/* 4 Top Metric Cards - backend values only */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">Registered signups</div>
              <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
                {report ? integer.format(report.signupCount) : unavailableText}
              </div>
              <div className="text-xs text-text-muted mt-1">Last {days} Sri Lanka calendar days</div>
            </div>

            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">Active</div>
              <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
                {report ? integer.format(report.statuses.active ?? 0) : unavailableText}
              </div>
              <div className="text-xs text-text-muted mt-1">Current status of accounts created in period</div>
            </div>

            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">Trialing</div>
              <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
                {report ? integer.format(report.statuses.trialing ?? 0) : unavailableText}
              </div>
              <div className="text-xs text-text-muted mt-1">Current status of accounts created in period</div>
            </div>

            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">No plan yet</div>
              <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
                {report ? integer.format(report.statuses.not_subscribed ?? 0) : unavailableText}
              </div>
              <div className="text-xs text-text-muted mt-1">Current status of accounts created in period</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Signups by period */}
            <div className="lg:col-span-7 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
              <h2 className="text-base font-bold text-text">Signups over time</h2>
              <p className="text-xs text-text-muted mt-0.5">Five-day periods; the last period may be shorter.</p>

              {loading && <p role="status" className="text-sm text-text-muted mt-6">Loading...</p>}
              {!loading && !report && <p role="status" className="text-sm text-text-muted mt-6">Unavailable</p>}
              {report && report.buckets.length === 0 && (
                <p role="status" className="text-sm text-text-muted mt-6">No signup periods returned.</p>
              )}
              {report && report.buckets.length > 0 && (
                <div className="mt-8 space-y-3">
                  {report.buckets.map((bucket) => {
                    const max = Math.max(1, ...report.buckets.map((item) => item.count));
                    return (
                      <div key={bucket.startAt} className="flex items-center gap-3 text-xs">
                        <span className="w-24 flex-shrink-0 text-text-muted">
                          {bucketLabel.format(new Date(bucket.startAt))}
                        </span>
                        <div className="flex-1 bg-background h-3 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${bucket.count / max * 100}%` }}
                          />
                        </div>
                        <span className="w-10 text-right font-semibold text-text">{bucket.count}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Signups by status */}
            <div className="lg:col-span-5 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-baseline justify-between">
                  <h2 className="text-base font-bold text-text">Signups by status</h2>
                  <span className="text-xs text-text-muted font-medium">
                    {report ? `Total ${integer.format(report.signupCount)}` : unavailableText}
                  </span>
                </div>

                {report && (
                  <div className="mt-6 space-y-4">
                    {statusEntries.map(([key, count]) => {
                      const total = report.signupCount;
                      return (
                        <div key={key}>
                          <div className="flex justify-between text-sm font-medium mb-1.5">
                            <span className="text-text">{statusLabels[key] ?? key}</span>
                            <span className="text-text font-semibold">{integer.format(count)}</span>
                          </div>
                          <div className="w-full bg-background h-3 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${total ? count / total * 100 : 0}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="text-xs text-text-muted pt-4 border-t border-border-subtle mt-4">
                Current subscription status of accounts created in the selected period.
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Signup periods table */}
            <div className="lg:col-span-7 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
              <h2 className="text-base font-bold text-text">Signup periods</h2>
              <p className="text-xs text-text-muted mt-0.5">
                Registered customer accounts (staff excluded) per five-day period. Cohort retention is unavailable.
              </p>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-background text-text-muted uppercase font-semibold border-b border-border-subtle">
                    <tr>
                      <th className="px-3 py-2.5">Period start</th>
                      <th className="px-3 py-2.5">Period end</th>
                      <th className="px-3 py-2.5 text-right">Signups</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {report ? report.buckets.map((bucket) => (
                      <tr key={bucket.startAt}>
                        <td className="px-3 py-2.5 text-text">{bucketLabel.format(new Date(bucket.startAt))}</td>
                        <td className="px-3 py-2.5 text-text-muted">{bucketLabel.format(new Date(bucket.endAt))}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-text">{bucket.count}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan={3} className="px-3 py-2.5 text-text-muted" role="status">{unavailableText}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Unavailable metrics */}
            <div className="lg:col-span-5 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
              <div>
                <h2 className="text-base font-bold text-text">Unavailable in backend mode</h2>
                <p className="text-xs text-text-muted mt-0.5">
                  These views need approved reporting data that the shared backend does not record yet.
                </p>

                <div className="mt-4 divide-y divide-border-subtle text-sm">
                  {["Funnel drop-off", "Trial and churn changes", "Cohort retention", "Referral performance"].map((label) => (
                    <div key={label} className="py-2.5 flex items-center justify-between">
                      <span className="text-text-muted">{label}</span>
                      <span className="font-semibold text-text-muted">Unavailable</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="text-[11px] text-text-muted pt-3 border-t border-border-subtle mt-4">
                No synthetic figures are shown in backend mode.
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* 4 Top Metric Cards - synthetic preview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">Visit to signup</div>
              <div className="text-3xl font-bold text-text mt-2">12.0%</div>
              <div className="text-xs text-text-muted mt-1">120 of 1,000 visits</div>
            </div>

            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">Plan to active</div>
              <div className="text-3xl font-bold text-text mt-2">44%</div>
              <div className="text-xs text-text-muted mt-1">40 of 90 who chose a plan</div>
            </div>

            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">Churn</div>
              <div className="text-3xl font-bold text-text mt-2">16.7%</div>
              <div className="text-xs text-text-muted mt-1">15 cancelled of 90 on a plan</div>
            </div>

            <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
              <div className="text-sm font-medium text-text-muted">Referral signups</div>
              <div className="text-3xl font-bold text-text mt-2">45</div>
              <div className="text-xs text-text-muted mt-1">37.5% of all signups</div>
            </div>
          </div>

          {/* Mid Row: Funnel drop-off & Trial changes */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
              <div>
                <h2 className="text-base font-bold text-text">Funnel drop-off</h2>
                <p className="text-xs text-text-muted mt-0.5">
                  Visitors who reach each step. Event names follow the shared event contract (X-02).
                </p>

                <div className="mt-6 space-y-4">
                  {initialFunnelMetrics.map((item) => (
                    <div key={item.step}>
                      <div className="flex justify-between text-xs font-medium text-text mb-1">
                        <span>{item.step}</span>
                        <span className="space-x-2">
                          <strong className="text-text">{item.count.toLocaleString()}</strong>
                          <span className="text-text-muted">{item.pctOfTotal}%</span>
                          {item.dropOffPct && (
                            <span className="text-text-muted">({item.dropOffPct}%)</span>
                          )}
                        </span>
                      </div>
                      <div className="w-full bg-background h-2.5 rounded-full overflow-hidden">
                        <div
                          className="bg-primary h-full rounded-full transition-all"
                          style={{ width: `${item.pctOfTotal}%` }}
                        ></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 pt-3 border-t border-border-subtle text-xs text-text-muted">
                Largest drop-off: completed onboarding to signed up (&gt;60%). Shared with Module 1 to improve the funnel.
              </div>
            </div>

            <div className="lg:col-span-5 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
              <div>
                <h2 className="text-base font-bold text-text">Trial and churn changes</h2>
                <p className="text-xs text-text-muted mt-0.5">Subscription state changes in the period (mock).</p>

                <div className="mt-6 divide-y divide-border-subtle text-sm">
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-text-muted">New trials started</span>
                    <span className="font-semibold text-text">{initialTrialChanges.newTrialsStarted}</span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-text-muted">Trials converted to active</span>
                    <span className="font-semibold text-text">{initialTrialChanges.trialsConvertedToActive}</span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-text-muted">Trials expired</span>
                    <span className="font-semibold text-text">{initialTrialChanges.trialsExpired}</span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-text-muted">Cancelled</span>
                    <span className="font-semibold text-text">{initialTrialChanges.cancelled}</span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-text-muted">Reactivated</span>
                    <span className="font-semibold text-text">{initialTrialChanges.reactivated}</span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="font-semibold text-text">Net active change</span>
                    <span className="font-bold text-primary">+{initialTrialChanges.netActiveChange}</span>
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-text-muted pt-3 border-t border-border-subtle mt-4">
                Trial status events are emitted on plan selection and recurring lifecycle renew checks.
              </div>
            </div>
          </div>

          {/* Bottom Row: Signup cohorts & Referral performance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm overflow-hidden">
              <div>
                <h2 className="text-base font-bold text-text">Signup cohorts</h2>
                <p className="text-xs text-text-muted mt-0.5">
                  Share of each 5-day signup cohort still on an active or trialing plan.
                </p>
              </div>

              <div className="mt-6 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-background text-text-muted uppercase font-semibold border-b border-border-subtle">
                    <tr>
                      <th className="px-3 py-2.5">Cohort</th>
                      <th className="px-3 py-2.5 text-center">Signups</th>
                      <th className="px-3 py-2.5 text-center">Period +1</th>
                      <th className="px-3 py-2.5 text-center">Period +2</th>
                      <th className="px-3 py-2.5 text-center">Period +3</th>
                      <th className="px-3 py-2.5 text-center">Period +4</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {initialSignupCohorts.map((row) => (
                      <tr key={row.cohort}>
                        <td className="px-3 py-2.5 font-medium text-text">{row.cohort}</td>
                        <td className="px-3 py-2.5 text-center text-text-muted font-semibold">{row.signups}</td>
                        {[row.p1, row.p2, row.p3, row.p4].map((value, index) => (
                          <td key={index} className="px-2 py-2.5 text-center">
                            {value !== null ? (
                              <span className="inline-block px-2.5 py-1 rounded bg-primary-subtle text-primary font-medium">
                                {value}%
                              </span>
                            ) : (
                              <span className="text-text-muted">-</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
              <div>
                <h2 className="text-base font-bold text-text">Referral performance</h2>
                <p className="text-xs text-text-muted mt-0.5">Signups and paid plans by source tag.</p>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-background text-text-muted uppercase font-semibold border-b border-border-subtle">
                      <tr>
                        <th className="px-3 py-2">Source</th>
                        <th className="px-3 py-2 text-right">Signups</th>
                        <th className="px-3 py-2 text-right">Paid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {initialReferralPerformance.map((row) => (
                        <tr key={row.source}>
                          <td className="px-3 py-2.5 text-text">{row.source}</td>
                          <td className="px-3 py-2.5 text-right font-medium text-text">{row.signups}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-primary">{row.paid}</td>
                        </tr>
                      ))}
                      <tr className="bg-background/70 font-semibold text-text">
                        <td className="px-3 py-2.5">Total</td>
                        <td className="px-3 py-2.5 text-right">120</td>
                        <td className="px-3 py-2.5 text-right text-primary">40</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-border-subtle space-y-1.5 text-[11px] text-text-muted">
                <p>
                  <strong>A/B hook:</strong> landing variant B 13.1% vs A 11.2% visit to signup. Sample too small to call a winner.
                </p>
                <p className="text-text-muted">
                  Attribution uses source tags only. No names or messages.
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
