"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { buildDigest, type DigestEntry } from "@/lib/scam-checker/ui/digest";
import { CATEGORY_LABELS } from "@/lib/scam-checker/boundary/taxonomy";

/**
 * M4-14 — the account dashboard's activity digest.
 *
 * Counts only, from the caller's own retained checks (`GET /api/history`, already own-row and
 * retention-filtered server-side). No trends, scores or safety claims: `undetermined` and
 * unlabelled rows are never presented as cleared, and "Not classified" keeps its real count.
 * The window toggle is a real button pair with `aria-pressed`; every bar has a text equivalent.
 */
export function ActivityDigest({
  entries,
  retentionDays,
  nowMs,
}: {
  entries: DigestEntry[];
  retentionDays: number | null;
  nowMs: number;
}) {
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const digest = useMemo(() => buildDigest(entries, nowMs, windowDays, retentionDays), [entries, nowMs, windowDays, retentionDays]);
  const maxCategory = Math.max(...digest.byCategory.map((c) => c.count), 1);
  const maxDay = Math.max(...digest.perDay.map((d) => d.count), 1);
  const topCount = digest.topCategory ? digest.byCategory.find((c) => c.id === digest.topCategory)?.count ?? 0 : 0;
  // Buckets are Sri Lanka days (D-14h): render the day-start instant in Asia/Colombo, not UTC,
  // or a bar beginning 18:30 UTC would be labelled with the previous UTC date.
  const dayLabel = (dayStart: number) => new Date(dayStart).toLocaleDateString("en-LK", { timeZone: "Asia/Colombo", month: "short", day: "numeric" });

  return (
    <Card className="mt-6" aria-labelledby="activity-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="activity-heading" className="text-xl font-semibold">Your activity</h2>
        <div role="group" aria-label="Activity window" className="flex gap-2">
          <Button variant={windowDays === 7 ? "primary" : "secondary"} aria-pressed={windowDays === 7} onClick={() => setWindowDays(7)}>Last 7 days</Button>
          <Button variant={windowDays === 30 ? "primary" : "secondary"} aria-pressed={windowDays === 30} onClick={() => setWindowDays(30)}>Last 30 days</Button>
        </div>
      </div>

      {digest.total === 0
        ? <p className="mt-3 text-muted">No checks in the last {windowDays} days yet. <Link className="link" href="/checker">Check a message</Link> and it will appear here.</p>
        : <>
            <p className="mt-3 text-lg font-medium tabular">{digest.total} {digest.total === 1 ? "check" : "checks"} in the last {windowDays} days</p>
            <dl className="mt-3 divide-y divide-border-subtle">
              <DigestRow label="Flagged (high risk / suspicious / potentially suspicious)" value={digest.flagged} />
              <DigestRow label="No obvious indicators" value={digest.cleared} />
              <DigestRow label="Undetermined" value={digest.undetermined} />
              {digest.unlabelled > 0 && <DigestRow label="No verdict recorded" value={digest.unlabelled} />}
            </dl>

            <section className="mt-5" aria-labelledby="activity-types-heading">
              <h3 id="activity-types-heading" className="font-semibold">Scam types in your checks</h3>
              <ul className="mt-3 space-y-2">
                {digest.byCategory.map((category) => (
                  <li key={category.id} className="flex items-center gap-3 text-sm">
                    <span className="w-40 shrink-0">{category.label}</span>
                    <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-primary-subtle">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${(100 * category.count) / maxCategory}%` }} />
                    </span>
                    <span className="tabular w-8 text-right font-medium">{category.count}</span>
                  </li>
                ))}
              </ul>
              {digest.topCategory && (
                <p className="mt-3 text-sm text-muted">
                  Most of your checks were {CATEGORY_LABELS[digest.topCategory]} — {topCount} of {digest.total}.{" "}
                  <Link className="link" href="/checker">Check another message</Link>
                </p>
              )}
            </section>

            <section className="mt-5" aria-labelledby="activity-days-heading">
              <h3 id="activity-days-heading" className="font-semibold">Checks per day (last 7 days)</h3>
              <div className="mt-3 flex h-12 items-end gap-1">
                {digest.perDay.map((day) => (
                  <div key={day.dayStart} className="flex h-full flex-1 flex-col justify-end">
                    <div aria-hidden="true" className="rounded-t bg-primary" style={{ height: `${Math.max((100 * day.count) / maxDay, day.count > 0 ? 8 : 2)}%` }} />
                    <span className="sr-only">{day.count} checks on {dayLabel(day.dayStart)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">{dayLabel(digest.perDay[0].dayStart)} – {dayLabel(digest.perDay[6].dayStart)} (Sri Lanka days)</p>
              <p className="mt-1 text-xs text-muted">Day bars are Sri Lanka days. Your daily check limit resets separately, at 05:30 Sri Lanka time.</p>
            </section>
          </>}

      {retentionDays !== null && (
        <p className="mt-4 text-sm text-muted">Showing checks kept by your plan ({retentionDays} days). Older checks are removed automatically.</p>
      )}
    </Card>
  );
}

function DigestRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular font-medium">{value}</dd>
    </div>
  );
}
