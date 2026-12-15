"use client";

import React from "react";
import { ShieldCheck, Lock, CheckCircle2, XCircle, AlertOctagon } from "lucide-react";

export default function AdminRolesPage() {
  const capabilities = [
    { name: "Read and export audit logs", support: "Not allowed", super: "Allowed" },
    { name: "View signups, plans and status", support: "Allowed", super: "Allowed" },
    { name: "View usage and category charts (counts only)", support: "Allowed", super: "Allowed" },
    { name: "Search and open user records", support: "Allowed", super: "Allowed" },
    { name: "Suspend accounts", support: "Not allowed", super: "Allowed" }, // FR-M5-10
    { name: "Reactivate accounts", support: "Not allowed", super: "Allowed" },
    { name: "Reply to support requests", support: "Allowed", super: "Allowed" },
    { name: "View mock revenue", support: "Allowed (View-only)", super: "Allowed" },
    { name: "Modify billing rates or pricing models", support: "Not allowed", super: "Allowed" },
    { name: "Change admin roles", support: "Not allowed", super: "Allowed" },
    { name: "See vault passwords, secret notes or checked messages", support: "Never", super: "Never" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-text">Roles and permissions</h1>
        <p className="text-sm text-text-muted mt-0.5">
          What each admin role can open and change. Draft for review.
        </p>
      </div>

      {/* Governance Banner */}
      <div className="bg-primary-subtle border border-primary/30 rounded-xl p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
        <p className="text-sm text-text">
          Every role change and every denied attempt is written to the audit log. Final limits follow the team access decision (M5-10).
        </p>
      </div>

      {/* Role Summary Cards (2 columns) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-success"></span>
            <h2 className="text-base font-bold text-text">Super admin</h2>
          </div>
          <p className="text-sm text-text-muted mt-2 leading-relaxed">
            Full access to business views, including revenue, user suspension moderation, and role management.
          </p>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-primary"></span>
            <h2 className="text-base font-bold text-text">Support admin</h2>
          </div>
          <p className="text-sm text-text-muted mt-2 leading-relaxed">
            Can view users, mock revenue (view-only), and answer support requests. Cannot suspend or reactivate accounts, edit pricing, or change roles (FR-M5-10).
          </p>
        </div>
      </div>

      {/* Capability Matrix Table */}
      <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-background border-b border-border-subtle text-xs font-semibold text-text-muted uppercase tracking-wider">
              <tr>
                <th className="px-6 py-4">Capability</th>
                <th className="px-6 py-4 text-center">Support admin</th>
                <th className="px-6 py-4 text-center">Super admin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {capabilities.map((row) => (
                <tr key={row.name} className="hover:bg-background transition">
                  <td className="px-6 py-4 font-medium text-text">
                    {row.name}
                  </td>
                  <td className="px-6 py-4 text-center">
                    {row.support === "Allowed" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success bg-success-subtle px-2.5 py-1 rounded-full">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Allowed
                      </span>
                    ) : row.support === "Not allowed" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted bg-background border border-border-subtle px-2.5 py-1 rounded-full">
                        <XCircle className="w-3.5 h-3.5 text-text-muted" />
                        Not allowed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-danger bg-danger-subtle px-2.5 py-1 rounded-full">
                        <AlertOctagon className="w-3.5 h-3.5" />
                        Never
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-center">
                    {row.super === "Allowed" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success bg-success-subtle px-2.5 py-1 rounded-full">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Allowed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-danger bg-danger-subtle px-2.5 py-1 rounded-full">
                        <AlertOctagon className="w-3.5 h-3.5" />
                        Never
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="p-4 bg-background border-t border-border-subtle text-xs text-text-muted flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-primary" />
            <span>Zero raw-content boundary: sensitive credentials never leave client encryption.</span>
          </div>
          <span className="text-[11px] text-text-muted">Team Decision M5-10</span>
        </div>
      </div>
    </div>
  );
}
