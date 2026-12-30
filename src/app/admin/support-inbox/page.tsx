"use client";

import React, { useEffect, useState } from "react";
import { Search, ShieldCheck, ChevronDown, CheckCircle2, Send, UserPlus } from "lucide-react";
import { useAdmin } from "@/lib/admin-store";
import { adminBackendMode, adminPageMessage, useAdminPage } from "@/lib/admin/use-admin-page";
import type { SupportMessage } from "@/lib/types/admin";

type TicketRow = {
  id: string; ticketNumber: string; email: string; subject: string;
  category: string; status: string; priority: string; createdAt: string;
};

function priorityText(priority: string) {
  if (priority === "High" || priority === "Urgent") return "text-danger";
  if (priority === "Medium" || priority === "Normal") return "text-warning";
  return "text-text-muted";
}

function priorityDot(priority: string) {
  if (priority === "High" || priority === "Urgent") return "bg-danger";
  if (priority === "Medium" || priority === "Normal") return "bg-warning";
  return "bg-border-control";
}

function statusDot(status: string) {
  const normalized = status.toLowerCase();
  if (normalized === "open" || normalized === "new") return "bg-primary";
  if (normalized === "in progress" || normalized === "in_progress") return "bg-success";
  return "bg-border-control";
}

export default function AdminSupportInboxPage() {
  const { supportTickets, replyToTicket, resolveTicket } = useAdmin();
  const [selectedTicketId, setSelectedTicketId] = useState<string>(adminBackendMode ? "" : "tkt-003");
  const [openRequests, setOpenRequests] = useState<number | null>();

  useEffect(() => {
    if (!adminBackendMode) return;
    const controller = new AbortController();
    fetch("/api/admin/monitoring", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Operations summary failed");
        const data: { openSupportRequests?: number } = await response.json();
        if (!controller.signal.aborted) {
          setOpenRequests(typeof data.openSupportRequests === "number" ? data.openSupportRequests : null);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setOpenRequests(null); });
    return () => controller.abort();
  }, []);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("Open");
  const [replyText, setReplyText] = useState("");

  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [resolving, setResolving] = useState(false);
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const params = new URLSearchParams({ search: searchTerm, page: String(page) });
  if (statusFilter !== "All") params.set("status", statusFilter);
  if (categoryFilter !== "All") params.set("category", categoryFilter);
  const inbox = useAdminPage<TicketRow>(`/api/admin/tickets?${params}`, "tickets", revision);
  const backendTickets = inbox.state === "ready" ? inbox.rows.map((ticket) => {
    const openedDate = new Date(ticket.createdAt).toLocaleDateString("en-LK", { timeZone: "Asia/Colombo" });
    return {
      ...ticket, user: ticket.email, age: openedDate, openedDate, accountStatus: "Unavailable",
      messages: [] as SupportMessage[], relatedAuditEntry: undefined,
    };
  }) : [];

  const filteredTickets = adminBackendMode ? backendTickets : supportTickets.filter((t) => {
    const matchesSearch =
      t.subject.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.user.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCat = categoryFilter === "All" || t.category === categoryFilter;
    const matchesStatus =
      statusFilter === "All"
        ? true
        : statusFilter === "Open"
        ? t.status !== "Resolved"
        : t.status === "Resolved";

    return matchesSearch && matchesCat && matchesStatus;
  });

  const selectedTicket =
    (adminBackendMode ? backendTickets : supportTickets).find((t) => t.id === selectedTicketId) ||
    filteredTickets[0] || (adminBackendMode ? undefined : supportTickets[0]);

  const [threadPage, setThreadPage] = useState(1);
  const [replying, setReplying] = useState(false);
  const threadPath = selectedTicket ? `/api/admin/tickets/${selectedTicket.id}/messages` : "";
  const thread = useAdminPage<{ id: string; author_type: string; body: string; created_at: string }>(
    threadPath ? `${threadPath}?page=${threadPage}` : "", "messages", revision,
  );
  const messages = adminBackendMode ? (thread.state === "ready" ? thread.rows.map((message) => ({
    id: message.id, sender: message.author_type === "staff" ? "Staff" : "Customer",
    senderType: message.author_type === "staff" ? "admin" : "user",
    timestamp: new Date(message.created_at).toLocaleString("en-LK", { timeZone: "Asia/Colombo" }),
    text: message.body,
  })) : []) : selectedTicket?.messages ?? [];

  const handleSendReply = async () => {
    if (!replyText.trim() || !selectedTicket) return;
    if (adminBackendMode) {
      setReplying(true);
      setResolutionError(null);
      try {
        const response = await fetch(threadPath, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: replyText }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          setResolutionError(data?.error ?? "Could not send the reply.");
          return;
        }
        setReplyText("");
        setSelectedTicketId(selectedTicket.id);
        if (statusFilter === "Open") { setStatusFilter("In Progress"); setPage(1); }
        setRevision((value) => value + 1);
      } catch {
        setResolutionError("Could not send the reply.");
      } finally {
        setReplying(false);
      }
      return;
    }
    replyToTicket(selectedTicket.id, replyText);
    setReplyText("");
  };

  const handleMarkResolved = async () => {
    if (!selectedTicket) return;
    if (!adminBackendMode) {
      resolveTicket(selectedTicket.id);
      return;
    }
    setResolving(true);
    setResolutionError(null);
    try {
      const response = await fetch(`/api/admin/tickets/${encodeURIComponent(selectedTicket.id)}/resolve`, { method: "PATCH" });
      if (response.status === 403 || response.status === 401) {
        setResolutionError("Staff access is required to resolve requests.");
        setRevision((value) => value + 1);
      } else if (!response.ok) {
        setResolutionError("Could not resolve the ticket. Refresh the list and try again.");
      } else {
        setRevision((value) => value + 1);
      }
    } catch {
      setResolutionError("Could not resolve the ticket. Refresh the list and try again.");
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Support inbox</h1>
          <p className="text-sm text-text-muted mt-0.5">
            {adminBackendMode ? "Review and resolve ticket summaries. Replies are sent in the app. Assignment is unavailable." : "Review and resolve user requests. Synthetic data only."}
          </p>
        </div>

        <div className="relative self-start sm:self-auto">
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-9 text-sm font-medium text-text hover:bg-background focus:outline-none focus:border-primary shadow-sm"
          >
            <option value="Open">Status: Open</option>
            {adminBackendMode && <option value="In Progress">Status: In progress</option>}
            <option value="Resolved">Status: Resolved</option>
            <option value="All">Status: All</option>
          </select>
          <ChevronDown className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {resolutionError && <p role="alert" className="text-sm text-danger">{resolutionError}</p>}

      {/* Support data privacy notice */}
      <div className="bg-primary-subtle border border-primary/30 rounded-xl p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
        <p className="text-sm text-text">
          Support admins see only what a user chose to send. Passwords, vault entries and checked messages are never attached to a request.
        </p>
      </div>

      {/* 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Open requests</div>
          <div className="text-3xl font-bold text-text mt-2">
            {adminBackendMode
              ? (openRequests === undefined ? "Loading..." : openRequests === null ? "Unavailable" : openRequests)
              : "7"}
          </div>
          <div className="text-xs text-text-muted mt-1">
            {adminBackendMode ? "Unresolved support requests now" : "Matches the Overview count"}
          </div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Waiting on user</div>
          <div className="text-3xl font-bold text-text mt-2">{adminBackendMode ? "—" : "2"}</div>
          <div className="text-xs text-text-muted mt-1">{adminBackendMode ? "Unavailable in this inbox" : "Reply sent, no answer yet"}</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Resolved this week</div>
          <div className="text-3xl font-bold text-text mt-2">{adminBackendMode ? "—" : "12"}</div>
          <div className="text-xs text-text-muted mt-1">{adminBackendMode ? "Unavailable in this inbox" : "Synthetic sample"}</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">First response</div>
          <div className="text-3xl font-bold text-text mt-2">{adminBackendMode ? "—" : "3 h"}</div>
          <div className="text-xs text-text-muted mt-1">{adminBackendMode ? "Unavailable in this inbox" : "Median, last 7 days"}</div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto flex-1 max-w-xl">
          <div className="relative w-full sm:w-72">
            <input
              type="text"
              placeholder="Search subject or user"
              value={searchTerm}
              maxLength={adminBackendMode ? 100 : undefined}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              className="w-full bg-surface border border-border-subtle rounded-lg pl-9 pr-3.5 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary shadow-sm"
            />
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          </div>

          <div className="relative w-full sm:w-40">
            <select
              value={categoryFilter}
              onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
              className="w-full appearance-none bg-surface border border-border-subtle rounded-lg px-3.5 py-2 pr-8 text-sm text-text focus:outline-none focus:border-primary shadow-sm"
            >
              <option value="All">Category: All</option>
              <option value="Billing">Billing</option>
              {adminBackendMode ? <>
                <option value="Scam Feedback">Scam Feedback</option>
                <option value="Vault Access">Vault Access</option>
                <option value="General">General</option>
              </> : <>
              <option value="Checker">Checker</option>
              <option value="Account">Account</option>
              <option value="Login">Login</option>
              <option value="Vault">Vault</option>
              </>}
            </select>
            <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

        </div>

        <div className="text-xs text-text-muted font-medium self-end sm:self-auto">
          {adminBackendMode ? `Rows on page: ${filteredTickets.length}` : `Showing ${filteredTickets.length} of 7 open requests`}
        </div>
      </div>

      {/* Main Split Layout: Tickets Table + Ticket Detail Pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Ticket List Table (7 cols) */}
        <div className="lg:col-span-7 bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-background border-b border-border-subtle text-xs font-semibold text-text-muted uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3">Request</th>
                  <th className="px-3 py-3">Category</th>
                  <th className="px-3 py-3">Priority</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {adminBackendMode && filteredTickets.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-4 text-text-muted" role="status">
                    {adminPageMessage(inbox.state, "tickets")}
                    {inbox.state === "error" && <button onClick={() => setRevision(revision + 1)}
                      className="ml-2 text-primary underline hover:text-primary-hover">Retry</button>}
                  </td></tr>
                )}
                {filteredTickets.map((ticket) => {
                  const isSelected = ticket.id === selectedTicket?.id;
                  return (
                    <tr
                      key={ticket.id}
                      onClick={() => { setSelectedTicketId(ticket.id); setThreadPage(1); setReplyText(""); }}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-primary-subtle" : "hover:bg-background"
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-text leading-tight">
                          {ticket.subject}
                        </div>
                        <div className="text-xs text-text-muted mt-0.5">{ticket.user}</div>
                      </td>
                      <td className="px-3 py-3.5 text-xs text-text-muted">
                        {ticket.category}
                      </td>
                      <td className="px-3 py-3.5">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${priorityText(ticket.priority)}`}>
                          <span className={`w-2 h-2 rounded-full ${priorityDot(ticket.priority)}`}></span>
                          {ticket.priority}
                        </span>
                      </td>
                      <td className="px-3 py-3.5">
                        <span className="inline-flex items-center gap-1.5 text-xs text-text">
                          <span className={`w-2 h-2 rounded-full ${statusDot(ticket.status)}`}></span>
                          {ticket.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs text-text-muted font-medium">
                        {ticket.age}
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
              <button disabled={inbox.state !== "ready" || inbox.nextPage === null}
                onClick={() => { if (inbox.state === "ready" && inbox.nextPage) setPage(inbox.nextPage); }}
                className="disabled:text-disabled-text">Next</button>
            </div>
          )}
        </div>

        {/* Right Ticket Detail Pane (5 cols) */}
        {selectedTicket && (
          <div className="lg:col-span-5 bg-surface rounded-xl border border-border-subtle p-6 shadow-sm space-y-6">
            <div>
              <h2 className="text-xl font-bold text-text leading-tight">
                {selectedTicket.subject}
              </h2>
              <div className="text-xs text-text-muted mt-1">
                {selectedTicket.user} · {selectedTicket.email}
              </div>
            </div>

            {/* Meta facts grid */}
            <div className="grid grid-cols-2 gap-y-2 text-xs py-3 border-y border-border-subtle">
              <div className="text-text-muted">Category</div>
              <div className="font-semibold text-text text-right">{selectedTicket.category}</div>

              <div className="text-text-muted">Priority</div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 font-semibold text-text">
                  <span className={`w-2 h-2 rounded-full ${priorityDot(selectedTicket.priority)}`}></span>
                  {selectedTicket.priority}
                </span>
              </div>

              <div className="text-text-muted">Status</div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 font-semibold text-text">
                  <span className={`w-2 h-2 rounded-full ${statusDot(selectedTicket.status)}`}></span>
                  {selectedTicket.status}
                </span>
              </div>

              <div className="text-text-muted">Opened</div>
              <div className="font-medium text-text text-right">{selectedTicket.openedDate}</div>

              <div className="text-text-muted">Account status</div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 font-semibold text-text">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      adminBackendMode ? "bg-border-control" : selectedTicket.accountStatus === "Suspended"
                        ? "bg-danger"
                        : "bg-success"
                    }`}
                  ></span>
                  {selectedTicket.accountStatus}
                </span>
              </div>
            </div>

            {/* Conversation messages */}
            <div className="space-y-4">
              <div className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                Conversation
              </div>

              <div className="space-y-3">
                {adminBackendMode && messages.length === 0 && <p role="status" className="text-xs text-text-muted">{adminPageMessage(thread.state, "messages")}</p>}
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3.5 rounded-xl text-xs space-y-1 ${
                      msg.senderType === "user"
                        ? "bg-background border border-border-subtle text-text"
                        : "bg-primary-subtle border border-primary/30 text-text"
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{msg.sender}</span>
                      <span className="text-[11px] font-normal text-text-muted">{msg.timestamp}</span>
                    </div>
                    <p className="leading-relaxed">{msg.text}</p>
                  </div>
                ))}

                {adminBackendMode && (
                  <div className="flex items-center gap-3 text-xs text-text-muted">
                    <button disabled={threadPage === 1} onClick={() => setThreadPage(threadPage - 1)} className="disabled:text-disabled-text">Previous messages</button>
                    <button disabled={thread.state !== "ready" || !thread.nextPage}
                      onClick={() => setThreadPage(threadPage + 1)} className="disabled:text-disabled-text">Next messages</button>
                  </div>
                )}

                {/* Related audit log box if present */}
                {selectedTicket.relatedAuditEntry && (
                  <div className="p-3 rounded-lg bg-warning-subtle border border-warning-border text-[11px] text-warning">
                    <strong>Related audit entry:</strong> {selectedTicket.relatedAuditEntry}
                  </div>
                )}
              </div>
            </div>

            {/* Privacy reminder */}
            <div className="bg-background rounded-lg p-3 text-[11px] text-text-muted border border-border-subtle flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
              <span>Never ask users for passwords, one-time codes or scam message text in support replies.</span>
            </div>

            {/* Reply Input Form */}
            <div className="space-y-3">
              <textarea
                rows={3}
                placeholder="Write a reply..."
                maxLength={adminBackendMode ? 4000 : undefined}
                disabled={adminBackendMode && (replying || selectedTicket.status === "Resolved")}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                className="w-full bg-surface border border-border-control rounded-xl p-3 text-xs text-text placeholder:text-text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-focus shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSendReply}
                  disabled={adminBackendMode && (replying || selectedTicket.status === "Resolved")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-xs font-semibold transition shadow-sm disabled:bg-disabled-bg disabled:text-disabled-text"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send reply</span>
                </button>

                <button
                  type="button"
                  onClick={handleMarkResolved}
                  disabled={adminBackendMode && (resolving || selectedTicket.status === "Resolved")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border-control bg-surface hover:bg-background text-text text-xs font-medium transition disabled:bg-disabled-bg disabled:text-disabled-text"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                  <span>{resolving ? "Resolving…" : "Mark resolved"}</span>
                </button>

                <button
                  type="button"
                  disabled={adminBackendMode}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-background text-text-muted text-xs font-medium transition disabled:bg-disabled-bg disabled:text-disabled-text"
                >
                  <UserPlus className="w-3.5 h-3.5 text-text-muted" />
                  <span>Assign to me</span>
                </button>
              </div>

              <p className="text-[11px] text-text-muted">
                {adminBackendMode ? "Staff replies and resolution are written to the audit log." : "Replies and status changes are written to the audit log."}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
