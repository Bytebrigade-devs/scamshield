"use client";

import React, { useState } from "react";
import { Download, Search, ShieldCheck, ChevronDown } from "lucide-react";
import { useAdmin } from "@/lib/admin-store";
import { adminBackendMode, adminPageMessage, useAdminPage } from "@/lib/admin/use-admin-page";

import { downloadAdminCsv } from "@/lib/admin/download-admin-csv";

type DirectoryRow = {
  id: string;
  name: string;
  email: string | null;
  plan: string | null;
  status: string;
  joinedAt: string | null;
  renewsAt: string | null;
};

const displayStatus: Record<string, string> = {
  active: "Active", trialing: "Trialing", cancelled: "Cancelled",
  suspended: "Suspended", past_due: "Past due", not_subscribed: "Not subscribed",
};

function displayDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString("en-LK", { timeZone: "Asia/Colombo" }) : "—";
}

export default function AdminUsersPage() {
  const { currentRole, users, suspendUser, reactivateUser, exportCsvData } = useAdmin();
  const [searchTerm, setSearchTerm] = useState("");
  const [planFilter, setPlanFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [selectedUserId, setSelectedUserId] = useState<string>("usr-001");

  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const params = new URLSearchParams({ search: searchTerm });
  if (planFilter !== "All") params.set("plan", planFilter.toLowerCase());
  if (statusFilter !== "All") params.set("status", statusFilter.toLowerCase().replace(" ", "_"));
  const exportPath = `/api/admin/users?${params}`;
  const directory = useAdminPage<DirectoryRow>(`${exportPath}&page=${page}`, "users", retry);

  async function exportUsers() {
    if (!adminBackendMode) {
      exportCsvData("Users");
      return;
    }
    setExporting(true);
    setExportError(null);
    setExportError(await downloadAdminCsv(exportPath, "scamshield-user-directory.csv"));
    setExporting(false);
  }
  const directoryUsers = directory.state === "ready" ? directory.rows.map((row) => ({
    id: row.id,
    name: row.name || "Name unavailable",
    email: row.email ?? "—",
    plan: row.plan ? row.plan[0].toUpperCase() + row.plan.slice(1) : "None",
    status: displayStatus[row.status] ?? "Unknown",
    joined: displayDate(row.joinedAt),
    renewal: displayDate(row.renewsAt),
    checksCount: "—",
    vaultCount: "—",
    billingAmount: 0,
    supportNotes: [],
  })) : [];

  // Modal states
  const [isSuspendModalOpen, setIsSuspendModalOpen] = useState(false);
  const [isReactivateModalOpen, setIsReactivateModalOpen] = useState(false);
  const [modalReason, setModalReason] = useState("");
  const [modalError, setModalError] = useState("");

  const filteredUsers = adminBackendMode ? directoryUsers : users.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesPlan = planFilter === "All" || u.plan === planFilter;
    const matchesStatus = statusFilter === "All" || u.status === statusFilter;
    return matchesSearch && matchesPlan && matchesStatus;
  });

  const selectableUsers = adminBackendMode ? directoryUsers : users;
  const selectedUser = selectableUsers.find((u) => u.id === selectedUserId) || selectableUsers[0];

  const handleOpenSuspend = () => {
    if (currentRole !== "admin") {
      alert("Role limit: Support admins cannot suspend accounts (Super admin required per FR-M5-10).");
      return;
    }
    setModalReason("");
    setModalError("");
    setIsSuspendModalOpen(true);
  };

  const handleOpenReactivate = () => {
    setModalReason("");
    setModalError("");
    setIsReactivateModalOpen(true);
  };

  const [moderating, setModerating] = useState(false);
  async function applyModeration(id: string, action: "suspend" | "reactivate") {
    setModerating(true);
    setModalError("");
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(id)}/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: modalReason }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setModalError(data?.error ?? "Could not update the subscription.");
        return;
      }
      setIsSuspendModalOpen(false);
      setIsReactivateModalOpen(false);
      setRetry((value) => value + 1);
    } catch {
      setModalError("Could not update the subscription.");
    } finally {
      setModerating(false);
    }
  }

  const handleConfirmSuspend = () => {
    if (!selectedUser) return;
    if (!modalReason.trim()) {
      setModalError("A reason is required to suspend an account.");
      return;
    }
    if (adminBackendMode) return void applyModeration(selectedUser.id, "suspend");
    const res = suspendUser(selectedUser.id, modalReason);
    if (!res.success) {
      setModalError(res.error || "Failed to suspend account");
      return;
    }
    setIsSuspendModalOpen(false);
  };

  const handleConfirmReactivate = () => {
    if (!selectedUser) return;
    if (!modalReason.trim()) {
      setModalError("A reason is required to reactivate an account.");
      return;
    }
    if (adminBackendMode) return void applyModeration(selectedUser.id, "reactivate");
    const res = reactivateUser(selectedUser.id, modalReason);
    if (!res.success) {
      setModalError(res.error || "Failed to reactivate account");
      return;
    }
    setIsReactivateModalOpen(false);
  };

  const getStatusDot = (status: string) => {
    switch (status) {
      case "Active":
        return "bg-success";
      case "Trialing":
        return "bg-primary";
      case "Suspended":
        return "bg-danger";
      default:
        return "bg-border-control";
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Users</h1>
          <p className="text-sm text-text-muted mt-0.5">
            {adminBackendMode ? "Review account records and moderate scam-check access." : "Search, review and manage accounts. Synthetic data only."}
          </p>
        </div>

        <button
          onClick={exportUsers}
          disabled={exporting || (adminBackendMode && directory.state !== "ready")}
          className="inline-flex items-center gap-2 bg-surface border border-border-subtle hover:bg-background text-text rounded-lg px-3.5 py-2 text-sm font-medium transition shadow-sm self-start sm:self-auto disabled:bg-disabled-bg disabled:text-disabled-text"
        >
          <Download className="w-4 h-4 text-text-muted" />
          <span>{exporting ? "Exporting…" : "Export CSV"}</span>
        </button>
      </div>

      {exportError && <p role="alert" className="text-sm text-danger">{exportError}</p>}

      {/* Role Limits Banner */}
      <div className="bg-primary-subtle border border-primary/30 rounded-xl p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
        <p className="text-sm text-text">
          <strong>Role limits (FR-M5-10):</strong> Support admins can view users, revenue figures (view-only), and answer tickets, but cannot suspend accounts, edit pricing, or change roles. {!adminBackendMode && "Every action is written to the audit log."}
        </p>
      </div>

      {/* Search and Filters Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-center gap-3 flex-1 max-w-2xl">
          {/* Search Input */}
          <div className="relative w-full sm:w-72">
            <input
              type="text"
              placeholder="Search by name or email"
              value={searchTerm}
              maxLength={adminBackendMode ? 100 : undefined}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="w-full bg-surface border border-border-subtle rounded-lg pl-9 pr-3.5 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary shadow-sm"
            />
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          </div>

          {/* Plan Filter */}
          <div className="relative w-full sm:w-40">
            <select
              value={planFilter}
              onChange={(e) => { setPlanFilter(e.target.value); setPage(1); }}
              className="w-full appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-8 text-sm text-text focus:outline-none focus:border-primary shadow-sm"
            >
              <option value="All">Plan: All</option>
              <option value="Guardian">Guardian</option>
              <option value="Sentinel">Sentinel</option>
              <option value="Aegis">Aegis</option>
              <option value="None">None</option>
            </select>
            <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Status Filter */}
          <div className="relative w-full sm:w-40">
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="w-full appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-8 text-sm text-text focus:outline-none focus:border-primary shadow-sm"
            >
              <option value="All">Status: All</option>
              <option value="Active">Active</option>
              <option value="Trialing">Trialing</option>
              <option value="Cancelled">Cancelled</option>
              {adminBackendMode && <option value="Past due">Past due</option>}
              <option value="Suspended">Suspended</option>
              <option value="Not subscribed">Not subscribed</option>
            </select>
            <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        <div className="text-xs text-text-muted font-medium">
          {adminBackendMode ? `Rows on page: ${filteredUsers.length}` : `Showing ${filteredUsers.length} of 120 users`}
        </div>
      </div>

      {/* Main Split Content: Table on Left + Detail Panel on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* User Table (8 cols) */}
        <div className="lg:col-span-7 xl:col-span-8 bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-background border-b border-border-subtle text-xs font-semibold text-text-muted uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3.5">User</th>
                  <th className="px-4 py-3.5">Plan</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-3 py-3.5 text-center">Checks</th>
                  <th className="px-3 py-3.5 text-center">Vault</th>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {adminBackendMode && filteredUsers.length === 0 && (
                  <tr><td colSpan={6} className="px-5 py-4 text-text-muted" role="status">
                    {adminPageMessage(directory.state, "users")}
                    {directory.state === "error" && (
                      <button className="ml-2 text-primary underline hover:text-primary-hover" onClick={() => setRetry(retry + 1)}>Retry</button>
                    )}
                  </td></tr>
                )}
                {filteredUsers.map((user) => {
                  const isSelected = user.id === selectedUser?.id;
                  return (
                    <tr
                      key={user.id}
                      onClick={() => setSelectedUserId(user.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-primary-subtle" : "hover:bg-background"
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-text">{user.name}</div>
                        <div className="text-xs text-text-muted">{user.email}</div>
                      </td>
                      <td className="px-4 py-3.5 text-text">
                        {user.plan === "None" ? "None" : user.plan}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 text-xs text-text">
                          <span className={`w-2 h-2 rounded-full ${getStatusDot(user.status)}`}></span>
                          {user.status}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-center text-text font-medium">
                        {user.checksCount}
                      </td>
                      <td className="px-3 py-3.5 text-center text-text font-medium">
                        {user.vaultCount}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedUserId(user.id);
                          }}
                          className={`text-xs font-semibold px-2.5 py-1 rounded transition ${
                            isSelected
                              ? "text-primary bg-primary-subtle"
                              : "text-primary hover:text-primary-hover hover:bg-primary-subtle"
                          }`}
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {adminBackendMode && (
            <div className="flex items-center gap-3 px-5 py-3 text-xs text-text-muted">
              <button disabled={page === 1} onClick={() => setPage(page - 1)} className="disabled:text-disabled-text">Previous</button>
              <span>Page {page}</span>
              <button disabled={directory.state !== "ready" || directory.nextPage === null}
                onClick={() => { if (directory.state === "ready" && directory.nextPage) setPage(directory.nextPage); }}
                className="disabled:text-disabled-text">
                Next
              </button>
            </div>
          )}
        </div>

        {/* User Detail Card (5 cols) */}
        {selectedUser && (
          <div className="lg:col-span-5 xl:col-span-4 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm sticky top-6 space-y-6">
            <div>
              <h2 className="text-xl font-bold text-text">{selectedUser.name}</h2>
              <p className="text-xs text-text-muted mt-0.5">{selectedUser.email}</p>
            </div>

            <div className="divide-y divide-border-subtle text-sm">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-text-muted">Plan</span>
                <span className="font-semibold text-text">
                  {selectedUser.plan}
                  {selectedUser.billingAmount > 0 ? `, LKR ${selectedUser.billingAmount.toLocaleString()}` : ""}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-text-muted">Status</span>
                <span className="inline-flex items-center gap-1.5 font-medium text-text">
                  <span className={`w-2 h-2 rounded-full ${getStatusDot(selectedUser.status)}`}></span>
                  {selectedUser.status}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-text-muted">Renews</span>
                <span className="font-medium text-text">{selectedUser.renewal}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-text-muted">Joined</span>
                <span className="font-medium text-text">{selectedUser.joined}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-text-muted">Checks this month</span>
                <span className="font-semibold text-text">{selectedUser.checksCount}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-text-muted">Vault entries</span>
                <span className="font-semibold text-text">
                  {selectedUser.vaultCount}{!adminBackendMode && " (count only)"}
                </span>
              </div>
            </div>

            {/* Support notes */}
            <div>
              <div className="text-xs font-semibold text-text uppercase tracking-wide mb-1">
                Support notes
              </div>
              {selectedUser.supportNotes && selectedUser.supportNotes.length > 0 ? (
                <div className="space-y-1 mt-1 text-xs text-text-muted bg-background p-2.5 rounded-lg border border-border-subtle">
                  {selectedUser.supportNotes.map((note, idx) => (
                    <div key={idx}>• {note}</div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-text-muted">{adminBackendMode ? "Support notes are unavailable." : "No open support notes for this user."}</p>
              )}
            </div>

            {/* Privacy Callout */}
            <div className="bg-background rounded-lg p-3 text-xs text-text-muted border border-border-subtle">
              Passwords, vault entries and pasted messages are never shown to admins.
            </div>

            {/* Suspend / Reactivate Action Buttons */}
            <div className="space-y-2 pt-2">
              {selectedUser.status === "Suspended" ? (
                <>
                  <button
                    onClick={handleOpenReactivate}
                    disabled={adminBackendMode && currentRole !== "admin"}
                    className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-sm font-semibold transition shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text"
                  >
                    Reactivate account
                  </button>
                  <button
                    disabled
                    className="w-full py-2.5 px-4 rounded-lg bg-disabled-bg text-disabled-text text-sm font-medium cursor-not-allowed"
                  >
                    Suspend account (already suspended)
                  </button>
                </>
              ) : (
                <>
                  {currentRole === "support" ? (
                    <div className="space-y-1.5">
                      <button
                        disabled
                        className="w-full py-2.5 px-4 rounded-lg bg-disabled-bg text-disabled-text text-sm font-medium cursor-not-allowed"
                        title="Role limit: Support admins cannot suspend accounts (FR-M5-10)"
                      >
                        Suspend account (Super admin only)
                      </button>
                      <p className="text-[11px] text-warning text-center">
                        Role limit: Support role cannot suspend accounts.
                      </p>
                    </div>
                  ) : (
                    <button
                      onClick={handleOpenSuspend}
                      className="w-full py-2.5 px-4 rounded-lg bg-danger hover:bg-danger-hover text-on-danger text-sm font-semibold transition shadow-sm"
                    >
                      Suspend account
                    </button>
                  )}
                  <button
                    disabled
                    className="w-full py-2.5 px-4 rounded-lg bg-disabled-bg text-disabled-text text-sm font-medium cursor-not-allowed"
                  >
                    Reactivate (account is active)
                  </button>
                </>
              )}
            </div>

            <p className="text-[11px] text-text-muted text-center">
              Suspending asks for a reason and is recorded in the audit log.
            </p>
          </div>
        )}
      </div>

      {/* Page 13: Suspend User Modal */}
      {isSuspendModalOpen && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] backdrop-blur-sm p-4">
          <div className="bg-surface rounded-2xl max-w-md w-full p-6 shadow-xl border border-border-subtle space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div>
              <h3 className="text-xl font-bold text-text">Suspend {selectedUser.name}?</h3>
              <p className="text-sm text-text-muted mt-2 leading-relaxed">
                {adminBackendMode ? "New scam checks are blocked. Login and read-only history remain available." : "This account loses access immediately. Vault data is not deleted. You can reactivate the account later."}
              </p>
            </div>

            <div>
              <label htmlFor="suspend-reason" className="block text-sm font-semibold text-text mb-1.5">
                Reason (required)
              </label>
              <textarea
                id="suspend-reason"
                rows={3}
                value={modalReason}
                onChange={(e) => setModalReason(e.target.value)}
                placeholder="Explain why this account is being suspended"
                className="w-full bg-surface border border-border-control rounded-xl p-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-danger focus:ring-1 focus:ring-danger"
              />
              {modalError && <p className="text-xs text-danger mt-1">{modalError}</p>}
            </div>

            <div className="text-xs text-text-muted">
              This action is written to the audit log.
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsSuspendModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-border-control text-text hover:bg-background text-sm font-medium transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSuspend}
                disabled={moderating}
                className="px-4 py-2 rounded-lg bg-danger hover:bg-danger-hover text-on-danger text-sm font-medium transition disabled:bg-disabled-bg disabled:text-disabled-text"
              >
                Suspend account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Page 14: Reactivate User Modal */}
      {isReactivateModalOpen && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] backdrop-blur-sm p-4">
          <div className="bg-surface rounded-2xl max-w-md w-full p-6 shadow-xl border border-border-subtle space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div>
              <h3 className="text-xl font-bold text-text">Reactivate {selectedUser.name}?</h3>
              <p className="text-sm text-text-muted mt-2 leading-relaxed">
                {adminBackendMode ? "Scam-check access is restored only if the saved original subscription is still valid." : "This account regains access to its plan and tools right away. Vault data was kept while the account was suspended."}
              </p>
            </div>

            <div>
              <label htmlFor="reactivate-reason" className="block text-sm font-semibold text-text mb-1.5">
                Reason (required)
              </label>
              <textarea
                id="reactivate-reason"
                rows={3}
                value={modalReason}
                onChange={(e) => setModalReason(e.target.value)}
                placeholder="Explain why this account is being reactivated"
                className="w-full bg-surface border border-border-control rounded-xl p-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-focus"
              />
              {modalError && <p className="text-xs text-danger mt-1">{modalError}</p>}
            </div>

            <div className="text-xs text-text-muted">
              This action is written to the audit log.
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsReactivateModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-border-control text-text hover:bg-background text-sm font-medium transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReactivate}
                disabled={moderating}
                className="px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-sm font-medium transition disabled:bg-disabled-bg disabled:text-disabled-text"
              >
                Reactivate account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
