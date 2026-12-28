"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {

  ShieldCheck,
  ChevronDown,
  ArrowLeft,



  ExternalLink,
} from "lucide-react";
import { useAdmin } from "@/lib/admin-store";
import {
  initialMonitoringComponents,
  initialMonitoringChecks,
  initialFailedSignins,
  initialScamChecksPerWeek,
} from "@/lib/seed-data";
import { m5BackendMode } from "@/lib/m5-mode";

type OperationsSummary = {
  openSupportRequests: number;
  auditEventsToday: number;
  asOf: string;
};

const UnavailablePanel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rounded-lg border border-dashed border-border-subtle bg-background p-4">
    <p className="text-sm font-semibold text-text-muted">{title}</p>
    <p className="text-xs text-text-muted mt-1 leading-relaxed">{children}</p>
  </div>
);

function BackendMonitoringPage() {
  const [operations, setOperations] = useState<OperationsSummary | null>();
  const [checkerCount, setCheckerCount] = useState<number | null>();

  useEffect(() => {
    const controller = new AbortController();
    async function loadOperations() {
      try {
        const response = await fetch("/api/admin/monitoring", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Operations summary failed");
        const data: OperationsSummary = await response.json();
        if (!controller.signal.aborted) setOperations(data);
      } catch {
        if (!controller.signal.aborted) setOperations(null);
      }
    }
    async function loadChecker() {
      try {
        const response = await fetch("/api/admin/overview?days=30", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Checker metrics failed");
        const data: { product?: { checker?: { count: number } | null } } = await response.json();
        const count = data.product?.checker?.count;
        if (!controller.signal.aborted) setCheckerCount(typeof count === "number" ? count : null);
      } catch {
        if (!controller.signal.aborted) setCheckerCount(null);
      }
    }
    void loadOperations();
    void loadChecker();
    return () => controller.abort();
  }, []);

  const loading = operations === undefined;
  const ready = operations !== null && operations !== undefined;
  const asOf = ready ? new Date(operations.asOf) : null;
  const validAsOf = asOf && Number.isFinite(asOf.getTime()) ? asOf : null;
  const timeLabel = validAsOf
    ? validAsOf.toLocaleTimeString("en-LK", {
        timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit", hour12: false,
      })
    : loading ? "Loading..." : "Unavailable";
  const dateLabel = validAsOf
    ? validAsOf.toLocaleDateString("en-LK", { timeZone: "Asia/Colombo", day: "numeric", month: "short", year: "numeric" })
    : null;
  const operationsValue = (value: number | undefined) =>
    value === undefined ? (loading ? "Loading..." : "Unavailable") : new Intl.NumberFormat("en-LK").format(value);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">System monitoring</h1>
          <p className="text-sm text-text-muted mt-0.5">
            Operations snapshot read from the backend. Component health, alert rules and activity trends are unavailable until approved data sources exist.
          </p>
        </div>
      </div>

      {/* Privacy Notice Banner */}
      <div className="bg-primary-subtle border border-primary/30 rounded-xl p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
        <p className="text-sm text-text">
          Monitoring shows component status and counts only. It never includes passwords, notes or message text.
        </p>
      </div>

      {/* Top 3 Summary Cards - backend values only */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Open support requests</div>
          <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
            {operationsValue(operations?.openSupportRequests)}
          </div>
          <div className="text-xs text-text-muted mt-1">Unresolved support tickets now</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Audit events today</div>
          <div className="text-3xl font-bold text-text mt-2" aria-live="polite">
            {operationsValue(operations?.auditEventsToday)}
          </div>
          <div className="text-xs text-text-muted mt-1">Recorded in the Asia/Colombo calendar day</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Last monitoring check</div>
          <div className="text-3xl font-bold text-text mt-2" aria-live="polite">{timeLabel}</div>
          <div className="text-xs text-text-muted mt-1">
            {dateLabel ? `${dateLabel}, Sri Lanka time` : "Backend snapshot time"}
          </div>
        </div>
      </div>

      {/* Components Status & Recent Checks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <h2 className="text-base font-bold text-text">Components</h2>
          <p className="text-xs text-text-muted mt-0.5">Current status of each part of ScamShield.</p>
          <div className="mt-4">
            <UnavailablePanel title="Unavailable">
              Component health checks are not recorded by the shared backend yet, so no status is shown.
            </UnavailablePanel>
          </div>
        </div>

        <div className="lg:col-span-5 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <h2 className="text-base font-bold text-text">Recent monitoring checks</h2>
          <p className="text-xs text-text-muted mt-0.5">Latest automated checks.</p>
          <div className="mt-4">
            <UnavailablePanel title="Unavailable">
              Automated monitoring check results are not recorded by the shared backend yet.
            </UnavailablePanel>
          </div>
        </div>
      </div>

      {/* Alerts Section */}
      <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
        <div className="p-5 border-b border-border-subtle">
          <h2 className="text-base font-bold text-text">Alerts</h2>
          <p className="text-xs text-text-muted mt-0.5">Alert rules and alert history.</p>
        </div>
        <div className="p-5">
          <UnavailablePanel title="Unavailable">
            Alert thresholds are not configured in the shared backend yet. No alerts or alert acknowledgement actions are available.
          </UnavailablePanel>
        </div>
      </div>

      {/* 4 Bottom Mini Panels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Scam activity */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Scam activity</h3>
            <p className="text-[11px] text-text-muted">Retained checks, last 30 days. Counts only.</p>
            <div className="mt-4 text-2xl font-bold text-text" aria-live="polite">
              {checkerCount === undefined ? "Loading..." : checkerCount === null ? "Unavailable" : new Intl.NumberFormat("en-LK").format(checkerCount)}
            </div>
            <p className="text-[11px] text-text-muted mt-1">Weekly buckets are unavailable.</p>
          </div>
          <div className="text-[11px] text-text-muted mt-2">Counts only, never message text.</div>
        </div>

        {/* Password security */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Password security</h3>
            <p className="text-[11px] text-text-muted">Flags from Module 3. Counts only.</p>
            <div className="mt-4">
              <UnavailablePanel title="Unavailable">
                Password-strength counts are not exposed by the shared backend yet.
              </UnavailablePanel>
            </div>
          </div>
          <div className="text-[11px] text-text-muted mt-2">Never passwords, sites or notes.</div>
        </div>

        {/* Digital Safety Score */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Digital Safety Score</h3>
            <p className="text-[11px] text-text-muted">Availability, not a score.</p>

            <div className="mt-3">
              <span className="inline-block text-xs font-semibold text-warning bg-warning-subtle px-2 py-0.5 rounded-full border border-warning-border">
                Not available
              </span>
              <p className="text-[11px] text-text-muted mt-1.5 leading-snug">
                Formula and weights are not approved, so no score is calculated.
              </p>
            </div>

            <div className="mt-3 divide-y divide-border-subtle text-xs">
              <div className="py-1.5 flex justify-between">
                <span className="text-text-muted">Password health</span>
                <span className="text-text font-medium">Under review</span>
              </div>
              <div className="py-1.5 flex justify-between">
                <span className="text-text-muted">Account security</span>
                <span className="text-text font-medium">Under review</span>
              </div>
              <div className="py-1.5 flex justify-between">
                <span className="text-text-muted">Scam activity</span>
                <span className="text-text font-medium">Non-scoring proposal</span>
              </div>
            </div>
          </div>
        </div>

        {/* Failed sign-ins */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Failed sign-ins</h3>
            <p className="text-[11px] text-text-muted">Authentication failures.</p>
            <div className="mt-4">
              <UnavailablePanel title="Unavailable">
                Sign-in failure logs are not recorded by the shared backend yet.
              </UnavailablePanel>
            </div>
          </div>
          <div className="text-[11px] text-text-muted mt-2">Needs authentication logs from Module 2.</div>
        </div>
      </div>
    </div>
  );
}

export default function AdminMonitoringPage() {
  return m5BackendMode ? <BackendMonitoringPage /> : <DemoMonitoringPage />;
}

function DemoMonitoringPage() {
  const { systemAlerts, acknowledgeAlert } = useAdmin();
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState("Last 24 hours");

  const selectedAlert = systemAlerts.find((a) => a.id === selectedAlertId);

  // Page 10: Alert Detail View
  if (selectedAlert) {
    return (
      <div className="space-y-6">
        <button
          onClick={() => setSelectedAlertId(null)}
          className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:text-primary-hover transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to monitoring
        </button>

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-text">
                {selectedAlert.alertType}
              </h1>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                  selectedAlert.severity === "High"
                    ? "bg-danger-subtle text-danger border-danger-border"
                    : selectedAlert.severity === "Medium"
                    ? "bg-warning-subtle text-warning border-warning-border"
                    : "bg-background text-text border-border-subtle"
                }`}
              >
                {selectedAlert.severity}
              </span>
              <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-primary-subtle text-primary border border-primary/30">
                {selectedAlert.status}
              </span>
            </div>
            <p className="text-sm text-text-muted mt-1">
              Alert detected {selectedAlert.timeDetected}. Synthetic data only.
            </p>
          </div>
        </div>

        {/* 2-Column Grid matching Page 10 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Summary + What we know (7 cols) */}
          <div className="lg:col-span-7 space-y-6">
            {/* Summary card */}
            <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
              <h2 className="text-base font-bold text-text mb-4">Summary</h2>
              <div className="divide-y divide-border-subtle text-sm">
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-text-muted">Alert type</span>
                  <span className="font-semibold text-text">{selectedAlert.alertType}</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-text-muted">Severity</span>
                  <span className="font-medium text-text">{selectedAlert.severity}</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-text-muted">Status</span>
                  <span className="font-medium text-text">{selectedAlert.status}</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-text-muted">Component</span>
                  <span className="font-semibold text-text">{selectedAlert.component}</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-text-muted">Related module</span>
                  <span className="font-medium text-text">{selectedAlert.relatedModule}</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-text-muted">Time detected</span>
                  <span className="font-medium text-text">{selectedAlert.timeDetected}</span>
                </div>
                <div className="py-2.5 flex items-start justify-between gap-4">
                  <span className="text-text-muted flex-shrink-0">Reason</span>
                  <span className="font-medium text-text text-right">{selectedAlert.reason}</span>
                </div>
              </div>
            </div>

            {/* What we know card */}
            <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
              <h2 className="text-base font-bold text-text">What we know</h2>
              <p className="text-xs text-text-muted mt-0.5">
                Counts and component status only. No message text.
              </p>

              <div className="mt-4 space-y-2.5">
                {selectedAlert.whatWeKnow.map((item, idx) => (
                  <div key={idx} className="p-3 bg-background rounded-lg text-xs text-text leading-relaxed border border-border-subtle">
                    {item}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Timeline + Suggested next steps + Actions (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            {/* Timeline */}
            <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
              <h2 className="text-base font-bold text-text">Timeline</h2>
              <p className="text-xs text-text-muted mt-0.5">Latest events for this alert.</p>

              <div className="mt-4 space-y-3">
                {selectedAlert.timeline.map((step, idx) => (
                  <div key={idx} className="flex items-start gap-3 text-xs">
                    <span className="font-mono text-text-muted font-semibold flex-shrink-0">{step.time}</span>
                    <span className="text-text leading-snug">{step.event}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Suggested next steps */}
            <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
              <h2 className="text-base font-bold text-text">Suggested next steps</h2>
              <p className="text-xs text-text-muted mt-0.5">For the admin to review.</p>

              <div className="mt-4 space-y-2">
                {selectedAlert.suggestedSteps.map((step, idx) => (
                  <div key={idx} className="text-xs text-text font-medium">
                    {step}
                  </div>
                ))}
              </div>
            </div>

            {/* Action buttons */}
            <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm space-y-3">
              <button
                disabled={process.env.NEXT_PUBLIC_M5_MODE === "backend"}
                onClick={() => {
                  acknowledgeAlert(selectedAlert.id);
                  alert("Alert acknowledged and recorded in the audit trail.");
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-xs font-semibold transition shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text"
              >
                Acknowledge alert
              </button>

              <Link
                href="/admin/support-inbox"
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg border border-border-control bg-surface hover:bg-background text-text text-xs font-medium transition"
              >
                <span>Open related support request</span>
                <ExternalLink className="w-3.5 h-3.5 text-text-muted" />
              </Link>

              <p className="text-[11px] text-text-muted text-center">
                {process.env.NEXT_PUBLIC_M5_MODE === "backend"
                  ? "This alert is a demo. Acknowledgement is unavailable."
                  : "Acknowledgement is simulated."}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Page 9: Main System Monitoring View
  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">System monitoring</h1>
          <p className="text-sm text-text-muted mt-0.5">
            Component health, alerts and activity trends. Synthetic data only. Last checked Oct 20, 2026, 09:45.
          </p>
        </div>

        <div className="relative self-start sm:self-auto">
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value)}
            className="appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-9 text-sm font-medium text-text hover:bg-background focus:outline-none focus:border-primary shadow-sm"
          >
            <option>Last 24 hours</option>
            <option>Last 7 days</option>
            <option>Last 30 days</option>
          </select>
          <ChevronDown className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Privacy Notice Banner */}
      <div className="bg-primary-subtle border border-primary/30 rounded-xl p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
        <p className="text-sm text-text">
          Monitoring shows component status and counts only. It never includes passwords, notes or message text.
        </p>
      </div>

      {/* Top 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Operational components</div>
          <div className="text-3xl font-bold text-text mt-2">5 of 6</div>
          <div className="text-xs text-text-muted mt-1">Web app, admin, database, sign–in, payments</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Need attention</div>
          <div className="text-3xl font-bold text-warning mt-2">1</div>
          <div className="text-xs text-text-muted mt-1">Scam checker (AI provider)</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Last monitoring check</div>
          <div className="text-3xl font-bold text-text mt-2">09:45</div>
          <div className="text-xs text-text-muted mt-1">5 checks in the last 45 minutes</div>
        </div>
      </div>

      {/* Components Status & Recent Checks (2 columns) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Components (7 cols) */}
        <div className="lg:col-span-7 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <h2 className="text-base font-bold text-text">Components</h2>
          <p className="text-xs text-text-muted mt-0.5">Current status of each part of ScamShield. Synthetic.</p>

          <div className="mt-4 divide-y divide-border-subtle">
            {initialMonitoringComponents.map((comp) => (
              <div key={comp.id} className="py-3 flex items-center justify-between text-sm">
                <div>
                  <div className="font-semibold text-text">{comp.name}</div>
                  <div className="text-xs text-text-muted">{comp.detail}</div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    comp.status === "Operational"
                      ? "text-success"
                      : comp.status === "Needs attention"
                      ? "text-warning"
                      : "text-danger"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      comp.status === "Operational"
                        ? "bg-success"
                        : comp.status === "Needs attention"
                        ? "bg-warning"
                        : "bg-danger"
                    }`}
                  ></span>
                  {comp.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Monitoring Checks (5 cols) */}
        <div className="lg:col-span-5 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <h2 className="text-base font-bold text-text">Recent monitoring checks</h2>
          <p className="text-xs text-text-muted mt-0.5">Latest automated checks. Synthetic.</p>

          <div className="mt-4 divide-y divide-border-subtle text-xs">
            {initialMonitoringChecks.map((chk) => (
              <div key={chk.id} className="py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-text-muted font-semibold">{chk.time}</span>
                  <span className="font-medium text-text">{chk.name}</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    chk.result === "Passed" ? "text-success" : "text-warning"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      chk.result === "Passed" ? "bg-success" : "bg-warning"
                    }`}
                  ></span>
                  {chk.result}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Alerts Section */}
      <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
        <div className="p-5 border-b border-border-subtle">
          <h2 className="text-base font-bold text-text">Alerts</h2>
          <p className="text-xs text-text-muted mt-0.5">
            5 active alerts: 1 high, 1 medium, 3 low. Examples only; alert thresholds are not set yet.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-background border-b border-border-subtle text-xs font-semibold text-text-muted uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3">Alert type</th>
                <th className="px-3 py-3">Severity</th>
                <th className="px-3 py-3">Time detected</th>
                <th className="px-4 py-3">Component</th>
                <th className="px-5 py-3">Reason</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {systemAlerts.map((alt) => (
                <tr key={alt.id} className="hover:bg-background transition">
                  <td className="px-5 py-3.5 font-semibold text-text leading-tight">
                    {alt.alertType}
                  </td>
                  <td className="px-3 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        alt.severity === "High"
                          ? "text-danger"
                          : alt.severity === "Medium"
                          ? "text-warning"
                          : "text-text-muted"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          alt.severity === "High"
                            ? "bg-danger"
                            : alt.severity === "Medium"
                            ? "bg-warning"
                            : "bg-border-control"
                        }`}
                      ></span>
                      {alt.severity}
                    </span>
                  </td>
                  <td className="px-3 py-3.5 text-xs text-text-muted whitespace-nowrap">
                    {alt.timeDetected}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-text font-medium">
                    {alt.component}
                  </td>
                  <td className="px-5 py-3.5 text-xs text-text-muted max-w-sm">
                    {alt.reason}
                  </td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <button
                      onClick={() => setSelectedAlertId(alt.id)}
                      className="px-3 py-1 rounded-lg border border-border-subtle text-xs font-medium text-text hover:bg-background hover:border-border-control transition"
                    >
                      View details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4 Bottom Mini Panels: Scam activity, Password security, Digital Safety Score, Failed sign-ins */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Scam activity */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Scam activity</h3>
            <p className="text-[11px] text-text-muted">Checks per week. Counts only.</p>

            <div className="mt-4 flex items-end justify-between gap-2 h-28 border-b border-border-subtle pb-1">
              {initialScamChecksPerWeek.map((item) => (
                <div key={item.week} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[10px] font-semibold text-text-muted">{item.checks}</span>
                  <div className="w-full bg-background h-20 rounded-t-sm flex items-end">
                    <div
                      style={{ height: `${(item.checks / 280) * 100}%` }}
                      className="w-full bg-primary rounded-t-sm"
                    ></div>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-text-muted mt-1">
              <span>Sep 21</span>
              <span>Sep 28</span>
              <span>Oct 5</span>
              <span>Oct 12</span>
            </div>
          </div>
          <div className="text-[11px] text-text-muted mt-2">Counts only, never message text.</div>
        </div>

        {/* Password security */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Password security</h3>
            <p className="text-[11px] text-text-muted">Flags from Module 3. Counts only.</p>

            <div className="mt-4 divide-y divide-border-subtle text-xs">
              <div className="py-2 flex justify-between">
                <span className="text-text-muted">Reused passwords</span>
                <span className="font-semibold text-text">9 users</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-text-muted">Weak passwords</span>
                <span className="font-semibold text-text">15 users</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-text-muted">Common passwords</span>
                <span className="font-semibold text-text">6 users</span>
              </div>
            </div>
          </div>
          <div className="text-[11px] text-text-muted mt-2">Never passwords, sites or notes.</div>
        </div>

        {/* Digital Safety Score */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Digital Safety Score</h3>
            <p className="text-[11px] text-text-muted">Availability, not a score.</p>

            <div className="mt-3">
              <span className="inline-block text-xs font-semibold text-warning bg-warning-subtle px-2 py-0.5 rounded-full border border-warning-border">
                Not available
              </span>
              <p className="text-[11px] text-text-muted mt-1.5 leading-snug">
                Formula and weights are not approved, so no score is calculated.
              </p>
            </div>

            <div className="mt-3 divide-y divide-border-subtle text-xs">
              <div className="py-1.5 flex justify-between">
                <span className="text-text-muted">Password health</span>
                <span className="text-text font-medium">Under review</span>
              </div>
              <div className="py-1.5 flex justify-between">
                <span className="text-text-muted">Account security</span>
                <span className="text-text font-medium">Under review</span>
              </div>
              <div className="py-1.5 flex justify-between">
                <span className="text-text-muted">Scam activity</span>
                <span className="text-text font-medium">Non–scoring proposal</span>
              </div>
            </div>
          </div>
        </div>

        {/* Failed sign-ins */}
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-text">Failed sign–ins</h3>
            <p className="text-[11px] text-text-muted">Daily, Oct 14 to Oct 20.</p>

            <div className="mt-4 flex items-end justify-between gap-1.5 h-28 border-b border-border-subtle pb-1">
              {initialFailedSignins.map((item) => (
                <div key={item.day} className="flex-1 flex flex-col items-center gap-1">
                  <span className={`text-[10px] font-semibold ${item.count === 12 ? "text-danger" : "text-text-muted"}`}>
                    {item.count}
                  </span>
                  <div className="w-full bg-background h-20 rounded-t-sm flex items-end">
                    <div
                      style={{ height: `${(item.count / 14) * 100}%` }}
                      className={`w-full rounded-t-sm ${
                        item.count === 12 ? "bg-warning" : "bg-primary"
                      }`}
                    ></div>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-text-muted mt-1 px-1">
              {initialFailedSignins.map((item) => (
                <span key={item.day}>{item.day}</span>
              ))}
            </div>
          </div>
          <div className="text-[11px] text-text-muted mt-2">
            Needs authentication logs from Module 2. Example data until they exist.
          </div>
        </div>
      </div>
    </div>
  );
}
