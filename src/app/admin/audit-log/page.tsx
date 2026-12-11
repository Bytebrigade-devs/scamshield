"use client";

import React, { useState } from "react";
import { Download, Search, ChevronDown, Lock } from "lucide-react";
import { canReadAuditLogs } from "@/lib/admin/rbac";
import { useAdmin } from "@/lib/admin-store";
import { adminBackendMode, adminPageMessage, useAdminPage } from "@/lib/admin/use-admin-page";
import { downloadAdminCsv } from "@/lib/admin/download-admin-csv";

type AuditRow = { id: string; time: string; admin: string; action: string; target: string; reason: string };

const backendActions = [
  ["CSV_METRICS_EXPORT", "Exported CSV"],
  ["ADMIN_ACTION_DENIED", "Denied admin action"],
  ["TICKET_RESOLVED", "Resolved ticket"],
  ["TICKET_REPLIED", "Replied to ticket"],
  ["ACCOUNT_SUSPENDED", "Suspended account"],
  ["ACCOUNT_REACTIVATED", "Reactivated account"],
  ["EXPIRED_SUSPENSION_RECOVERED", "Closed expired suspension"],
];

const colomboDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit",
});
const calendarWindows: Record<string, number> = { "Today (Sri Lanka)": 1, "Last 7 Sri Lanka days": 7, "Last 30 Sri Lanka days": 30 };

export default function AdminAuditLogPage() {
  const { auditLogs, exportCsvData, currentRole } = useAdmin();
  const [searchTerm, setSearchTerm] = useState("");
  const [actionFilter, setActionFilter] = useState("All");
  const [adminFilter, setAdminFilter] = useState("All");
  const [resultFilter, setResultFilter] = useState("All");
  const [timeRange, setTimeRange] = useState(adminBackendMode ? "Last 7 Sri Lanka days" : "Last 7 days");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const params = new URLSearchParams({ search: searchTerm });
  if (adminBackendMode) {
    const today = new Date(`${colomboDate.format(new Date())}T00:00:00Z`);
    const days = calendarWindows[timeRange];
    const from = new Date(today);
    from.setUTCDate(today.getUTCDate() - days + 1);
    params.set("from", from.toISOString().slice(0, 10));
    params.set("to", today.toISOString().slice(0, 10));
    if (actionFilter !== "All") params.set("action", actionFilter);
    if (adminFilter !== "All") params.set("role", adminFilter === "Super admin" ? "admin" : "support");
  }
  const exportPath = `/api/admin/audit-logs?${params}`;
  const allowed = !adminBackendMode || canReadAuditLogs(currentRole);
  const audit = useAdminPage<AuditRow>(allowed ? `${exportPath}&page=${page}` : "", "entries", revision);

  async function exportLogs() {
    if (!adminBackendMode) {
      exportCsvData("Audit_Log");
      return;
    }
    setExporting(true);
    setExportError(null);
    const error = await downloadAdminCsv(exportPath, "scamshield-audit-log.csv");
    setExportError(error);
    setExporting(false);
    if (!error || error.startsWith("Administrator access")) setRevision((value) => value + 1);
  }

  const filteredLogs = adminBackendMode
    ? audit.state === "ready"
      ? audit.rows.map((row) => ({
        ...row,
        time: new Date(row.time).toLocaleString("en-LK", { timeZone: "Asia/Colombo" }),
        action: backendActions.find(([code]) => code === row.action)?.[1] ?? row.action,
        result: row.action === "ADMIN_ACTION_DENIED" ? "Denied"
          : backendActions.some(([code]) => code === row.action) ? "Success" : "—",
      }))
      : []
    : auditLogs.filter((log) => {
    const matchesSearch =
      log.admin.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.target.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.reason.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesAction = actionFilter === "All" || log.action === actionFilter;
    const matchesAdmin = adminFilter === "All" || log.admin === adminFilter;
    const matchesResult = resultFilter === "All" || log.result === resultFilter;

    return matchesSearch && matchesAction && matchesAdmin && matchesResult;
  });

  if (!allowed) return <p role="status">Administrator access is required to read the audit log.</p>;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Audit log</h1>
          <p className="text-sm text-text-muted mt-0.5">
            {adminBackendMode ? "Operational audit records. CSV export is available to administrators." : "Every admin action is recorded in the operational log. Simulated session records for preview."}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              value={timeRange}
              onChange={(e) => { setTimeRange(e.target.value); setPage(1); }}
              className="appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-9 text-sm font-medium text-text hover:bg-background focus:outline-none focus:border-primary shadow-sm"
            >
              {adminBackendMode ? Object.keys(calendarWindows).map((label) => <option key={label}>{label}</option>) : <>
                <option>Last 24 hours</option>
                <option>Last 7 days</option>
                <option>Last 30 days</option>
              </>}
            </select>
            <ChevronDown className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <button
            onClick={exportLogs}
            disabled={exporting || (adminBackendMode && audit.state !== "ready")}
            className="inline-flex items-center gap-2 bg-surface border border-border-subtle hover:bg-background text-text rounded-lg px-3.5 py-2 text-sm font-medium transition shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            <Download className="w-4 h-4 text-text-muted" />
            <span>{exporting ? "Exporting…" : "Export CSV"}</span>
          </button>
        </div>
      </div>

      {exportError && <p role="alert" className="text-sm text-danger">{exportError}</p>}

      {/* Search and Filters Bar */}
      <div className="flex flex-col sm:flex-row items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[240px]">
          <input
            type="text"
            placeholder="Search by admin, action or target"
            value={searchTerm}
            maxLength={adminBackendMode ? 100 : undefined}
            onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
            className="w-full bg-surface border border-border-subtle rounded-lg pl-9 pr-3.5 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary shadow-sm"
          />
          <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
        </div>

        <div className="relative w-full sm:w-44">
          <select
            value={actionFilter}
            onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}
            className="w-full appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-8 text-sm text-text focus:outline-none focus:border-primary shadow-sm"
          >
            <option value="All">Action: All</option>
            {adminBackendMode ? backendActions.map(([code, label]) => <option key={code} value={code}>{label}</option>) : <>
            <option value="Suspended account">Suspended account</option>
            <option value="Reactivated account">Reactivated account</option>
            <option value="Viewed user record">Viewed user record</option>
            <option value="Exported CSV">Exported CSV</option>
            <option value="Viewed revenue">Viewed revenue</option>
            <option value="Changed role">Changed role</option>
            </>}
          </select>
          <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        <div className="relative w-full sm:w-40">
          <select
            value={adminFilter}
            onChange={(e) => { setAdminFilter(e.target.value); setPage(1); }}
            className="w-full appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-8 text-sm text-text focus:outline-none focus:border-primary shadow-sm"
          >
            <option value="All">Admin: All</option>
            <option value="Super admin">Super admin</option>
            <option value="Support admin">Support admin</option>
          </select>
          <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        <div className="relative w-full sm:w-36">
          <select
            value={resultFilter}
            disabled={adminBackendMode}
            title={adminBackendMode ? "Use the action filter for denied actions." : undefined}
            onChange={(e) => setResultFilter(e.target.value)}
            className="w-full appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-8 text-sm text-text focus:outline-none focus:border-primary shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text"
          >
            <option value="All">Result: All</option>
            <option value="Success">Success</option>
            <option value="Denied">Denied</option>
          </select>
          <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-background border-b border-border-subtle text-xs font-semibold text-text-muted uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3.5">Time</th>
                <th className="px-4 py-3.5">Admin</th>
                <th className="px-5 py-3.5">Action</th>
                <th className="px-4 py-3.5">Target</th>
                <th className="px-4 py-3.5">Result</th>
                <th className="px-5 py-3.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {adminBackendMode && filteredLogs.length === 0 && (
                <tr><td colSpan={6} className="px-5 py-4 text-text-muted" role="status">
                  {adminPageMessage(audit.state, "audit entries")}
                  {audit.state === "error" && (
                    <button className="ml-2 text-primary underline hover:text-primary-hover" onClick={() => setRevision(revision + 1)}>Retry</button>
                  )}
                </td></tr>
              )}
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-background transition-colors">
                  <td className="px-5 py-3.5 text-xs text-text-muted whitespace-nowrap font-medium">
                    {log.time}
                  </td>
                  <td className="px-4 py-3.5 text-text font-medium">
                    {log.admin}
                  </td>
                  <td className="px-5 py-3.5 text-text font-semibold">
                    {log.action}
                  </td>
                  <td className="px-4 py-3.5 text-text">
                    {log.target}
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        log.result === "Success" ? "text-success" : log.result === "Denied" ? "text-danger" : "text-text-muted"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          log.result === "Success" ? "bg-success" : log.result === "Denied" ? "bg-danger" : "bg-border-control"
                        }`}
                      ></span>
                      {log.result}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-text-muted">
                    {log.reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {adminBackendMode && (
          <div className="flex items-center gap-3 px-5 py-3 text-xs text-text-muted">
            <button disabled={page === 1} onClick={() => setPage(page - 1)} className="disabled:text-disabled-text">Previous</button>
            <span>Page {page}</span>
            <button disabled={audit.state !== "ready" || audit.nextPage === null}
              onClick={() => { if (audit.state === "ready" && audit.nextPage) setPage(audit.nextPage); }}
              className="disabled:text-disabled-text">
              Next
            </button>
          </div>
        )}

        {/* Footer info banner */}
        <div className="p-4 bg-background border-t border-border-subtle text-xs text-text-muted flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-primary" />
            <span>
              <strong>Audit Trail:</strong> {adminBackendMode
                ? "Records are read from the audit service. Use the action filter to find denied actions."
                : "Simulated in preview session storage; production schema enforces PostgreSQL RLS with revoked UPDATE/DELETE privileges."}
            </span>
          </div>
          <span className="text-[11px] text-text-muted">IS2901 M5 Compliance</span>
        </div>
      </div>
    </div>
  );
}
