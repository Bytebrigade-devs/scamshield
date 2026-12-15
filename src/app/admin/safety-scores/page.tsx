"use client";

import React from "react";
import { adminBackendMode } from "@/lib/admin/use-admin-page";


export default function AdminSafetyScorePage() {
  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-text">Digital Safety Score</h1>
        <p className="text-sm text-text-muted mt-0.5">
          Admin aggregation view. Draft design for layout review.
        </p>
      </div>

      {/* Amber Warning Notice: Formula not approved */}
      <div className="bg-warning-subtle border border-warning-border rounded-xl p-4 flex items-start gap-3">
        <span className="w-2.5 h-2.5 rounded-full bg-warning flex-shrink-0 mt-1.5"></span>
        <div className="text-sm text-warning">
          <strong className="font-semibold">Formula not approved</strong> — No weights or thresholds are approved, so no real scores are shown. A missing input is never shown as safe.
        </div>
      </div>

      {/* 3 Pillar Component Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Pillar 1: Password health */}
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text">Password health</h2>
              <span className="text-[11px] font-semibold text-warning bg-warning-subtle border border-warning-border px-2 py-0.5 rounded-full">
                Under review
              </span>
            </div>
            <div className="text-xs text-text-muted mt-0.5 font-medium">Module 3</div>
            <p className="text-xs text-text-muted mt-3 leading-relaxed">
              Counts only: weak and reused totals. Never passwords, sites or notes.
            </p>
          </div>

          <div className="pt-6 border-t border-border-subtle mt-6">
            <div className="text-xl font-bold text-text-muted">Not scored yet</div>
          </div>
        </div>

        {/* Pillar 2: Account security */}
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text">Account security</h2>
              <span className="text-[11px] font-semibold text-warning bg-warning-subtle border border-warning-border px-2 py-0.5 rounded-full">
                Under review
              </span>
            </div>
            <div className="text-xs text-text-muted mt-0.5 font-medium">Module 2</div>
            <p className="text-xs text-text-muted mt-3 leading-relaxed">
              Account-security facts only. Plan, price and payment never affect the score.
            </p>
          </div>

          <div className="pt-6 border-t border-border-subtle mt-6">
            <div className="text-xl font-bold text-text-muted">Not scored yet</div>
          </div>
        </div>

        {/* Pillar 3: Scam activity */}
        <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-text">Scam activity</h2>
              <span className="text-[11px] font-semibold text-warning bg-warning-subtle border border-warning-border px-2 py-0.5 rounded-full">
                Non-scoring proposal
              </span>
            </div>
            <div className="text-xs text-text-muted mt-0.5 font-medium">Module 4</div>
            <p className="text-xs text-text-muted mt-3 leading-relaxed">
              Availability and limitations only. Running more checks never raises the score.
            </p>
          </div>

          <div className="pt-6 border-t border-border-subtle mt-6">
            <div className="text-xl font-bold text-text-muted">Not scored yet</div>
          </div>
        </div>
      </div>

      {/* Per-user score view */}
      <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
        <div className="p-5 border-b border-border-subtle">
          <h2 className="text-base font-bold text-text">Per–user score view</h2>
          <p className="text-xs text-text-muted mt-0.5">
            {adminBackendMode
              ? "Approved score inputs are required before this view can show account summaries."
              : "Components shown separately. Synthetic users, counts only."}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-background border-b border-border-subtle text-xs font-semibold text-text-muted uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3.5">User</th>
                <th className="px-4 py-3.5">Password health</th>
                <th className="px-4 py-3.5">Account security</th>
                <th className="px-4 py-3.5">Scam activity</th>
                <th className="px-4 py-3.5 text-right">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {adminBackendMode ? (
                <tr><td colSpan={5} className="px-5 py-4 text-sm text-text-muted">
                  Not scored yet. No approved score data is available.
                </td></tr>
              ) : <>
              <tr className="hover:bg-background transition">
                <td className="px-5 py-3.5 font-semibold text-text">Nimal P.</td>
                <td className="px-4 py-3.5 text-text">2 reused, 1 weak</td>
                <td className="px-4 py-3.5 text-text">Login protection on</td>
                <td className="px-4 py-3.5 text-text-muted italic">Not scored yet</td>
                <td className="px-4 py-3.5 text-right font-medium text-text-muted">Not scored yet</td>
              </tr>
              <tr className="hover:bg-background transition">
                <td className="px-5 py-3.5 font-semibold text-text">Sachini R.</td>
                <td className="px-4 py-3.5 text-text-muted">Not available</td>
                <td className="px-4 py-3.5 text-text-muted">Not available</td>
                <td className="px-4 py-3.5 text-text-muted italic">Not scored yet</td>
                <td className="px-4 py-3.5 text-right font-medium text-text-muted">Not scored yet</td>
              </tr>
              <tr className="hover:bg-background transition">
                <td className="px-5 py-3.5 font-semibold text-text">Kasun D.</td>
                <td className="px-4 py-3.5 text-text-muted">Not available</td>
                <td className="px-4 py-3.5 text-text-muted">Not available</td>
                <td className="px-4 py-3.5 text-text-muted italic">Not scored yet</td>
                <td className="px-4 py-3.5 text-right font-medium text-text-muted">Not scored yet</td>
              </tr>
              </>}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rules the aggregation must follow card */}
      <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
        <h2 className="text-base font-bold text-text mb-4">
          Rules the aggregation must follow
        </h2>

        <div className="divide-y divide-border-subtle text-sm">
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="font-medium text-text">Missing input</span>
            <span className="text-text-muted text-sm">Shown as &quot;Not scored yet&quot;, never as zero or safe</span>
          </div>

          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="font-medium text-text">Subscription</span>
            <span className="text-text-muted text-sm">Plan, price and payment status never change the score</span>
          </div>

          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="font-medium text-text">Scam checks</span>
            <span className="text-text-muted text-sm">Running more checks never raises safety</span>
          </div>

          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="font-medium text-text">Privacy</span>
            <span className="text-text-muted text-sm">No passwords, notes or raw messages reach this view</span>
          </div>
        </div>
      </div>
    </div>
  );
}
