"use client";

import React, { useEffect, useState } from "react";
import { initialScamCategories } from "@/lib/seed-data";

const dailyVolume = [
  { day: "Oct 06", count: 48 },
  { day: "Oct 08", count: 56 },
  { day: "Oct 10", count: 62 },
  { day: "Oct 12", count: 71 },
  { day: "Oct 14", count: 68 },
  { day: "Oct 16", count: 79 },
  { day: "Oct 18", count: 85 },
];

const backend = process.env.NEXT_PUBLIC_M5_MODE === "backend";
type Checker = { count: number; groups: { category: string; analysisStatus: string; count: number }[] };

export default function ScamIntelligencePage() {
  const [checker, setChecker] = useState<Checker | null>();
  useEffect(() => {
    if (!backend) return;
    const controller = new AbortController();
    fetch("/api/admin/overview?days=30", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => response.ok ? (await response.json()).product?.checker : null)
      .then((data) => { if (!controller.signal.aborted) setChecker(data ?? null); })
      .catch(() => { if (!controller.signal.aborted) setChecker(null); });
    return () => controller.abort();
  }, []);
  const categories = backend ? initialScamCategories.map((item) => {
    const count = checker?.groups.filter((group) => group.category === item.code)
      .reduce((sum, group) => sum + group.count, 0) ?? 0;
    return { ...item, count, percentage: checker?.count ? Number((count / checker.count * 100).toFixed(1)) : 0 };
  }).sort((a, b) => b.count - a.count) : initialScamCategories;
  const state = checker === undefined ? "Loading…" : "Unavailable";
  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-text">
              Scam Intelligence & Threat Feed
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs bg-primary-subtle text-primary border border-primary/30 font-medium">
              M5-04 · Canonical X-13 Taxonomy
            </span>
          </div>
          <p className="text-sm text-text-muted mt-1">
            {backend ? "Aggregated counts of retained checks in the last 30 days. No raw content is included." : "Synthetic taxonomy and trend preview."}
          </p>
        </div>
      </div>

      {/* Top 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Total checks classified</div>
          <div className="text-3xl font-bold text-text mt-2">{backend ? checker?.count ?? state : 900}</div>
          <div className="text-xs text-text-muted mt-1">Categorized under X-13 contract</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">Top category</div>
          <div className="text-3xl font-bold text-primary mt-2">{backend ? (checker ? (checker.count ? categories[0].category : "No checks") : state) : "Phishing"}</div>
          <div className="text-xs text-text-muted mt-1">{backend ? (checker?.count ? `${categories[0].percentage}% of retained checks` : "Last 30 days") : "45.5% of submitted checks"}</div>
        </div>

        <div className="bg-surface rounded-xl border border-border-subtle p-5 shadow-sm">
          <div className="text-sm font-medium text-text-muted">High-concern flagged</div>
          <div className="text-3xl font-bold text-danger mt-2">{backend ? "Unavailable" : "727"}</div>
          <div className="text-xs text-text-muted mt-1">Triggered security warnings</div>
        </div>
      </div>

      {/* Category Breakdown Table */}
      <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-sm">
        <div className="p-5 border-b border-border-subtle">
          <h2 className="text-base font-bold text-text">Shared taxonomy breakdown (X-13)</h2>
          <p className="text-xs text-text-muted mt-0.5">
            Standard threat taxonomy agreed between Module 4 AI Checker and Module 5 Analytics.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-background border-b border-border-subtle text-xs font-semibold text-text-muted uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3">Category</th>
                <th className="px-4 py-3">X-13 Contract Code</th>
                <th className="px-4 py-3 text-right">Volume</th>
                <th className="px-4 py-3 text-right">Share</th>
                <th className="px-5 py-3 text-right">High Concern</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {backend && !checker && <tr><td className="px-5 py-4 text-text-muted" colSpan={5} role="status">{state}</td></tr>}
              {(!backend || checker) && categories.map((cat) => (
                <tr key={cat.code} className="hover:bg-background transition">
                  <td className="px-5 py-3.5 font-semibold text-text">{cat.category}</td>
                  <td className="px-4 py-3.5 text-xs font-mono text-text-muted">{cat.code}</td>
                  <td className="px-4 py-3.5 text-right font-medium text-text">{cat.count}</td>
                  <td className="px-4 py-3.5 text-right font-medium text-primary">{cat.percentage}%</td>
                  <td className="px-5 py-3.5 text-right font-semibold text-danger">{backend ? "—" : cat.flaggedHighRisk}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daily Volume Trend */}
      <div className="bg-surface rounded-xl border border-border-subtle p-6 shadow-sm">
        <h2 className="text-base font-bold text-text">14-Day evaluation volume trend</h2>
        <p className="text-xs text-text-muted mt-0.5">
          {backend ? "Trend and anomaly rules are unavailable." : "Synthetic example of a spike and an anomaly alert."}
        </p>

        <div className="mt-6 flex items-end justify-between gap-3 h-36 border-b border-border-subtle pb-2">
          {!backend && dailyVolume.map((item) => (
            <div key={item.day} className="flex-1 flex flex-col items-center gap-1.5">
              <span className={`text-xs font-semibold ${item.count >= 80 ? "text-danger" : "text-text"}`}>
                {item.count}
              </span>
              <div className="w-full bg-background h-24 rounded-t-sm flex items-end">
                <div
                  style={{ height: `${(item.count / 90) * 100}%` }}
                  className={`w-full rounded-t-sm transition-all ${
                    item.count >= 80 ? "bg-warning" : "bg-primary"
                  }`}
                ></div>
              </div>
              <span className="text-[11px] text-text-muted mt-1">{item.day}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
