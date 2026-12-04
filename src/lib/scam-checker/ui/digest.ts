/**
 * M4-14 — activity digest view model (pure).
 *
 * Summarizes the caller's own retained checks over a rolling 7- or 30-day window, using the agreed
 * X-13 vocabulary and the draft verdict labels — counts only, never trends, scores or safety claims
 * (FR-M4-18, amended 4 December 2026 to add the 30-day window).
 *
 * Pure: no I/O, no env, no clock. The caller supplies the entries (already own-row and
 * retention-filtered by `GET /api/history`), `now`, the window, and the caller's current retention
 * in days. Nothing here re-keys, merges or invents rows.
 *
 * Window rule (pinned by tests): an entry is in the window iff
 * `now - windowDays * DAY_MS < createdAt <= now`. Exactly at the lower boundary is OUT; a future
 * timestamp is OUT.
 *
 * Day buckets for the activity strip are **Sri Lanka calendar days**, not UTC days (defect D-14h,
 * 4 December 2026). Every other date on the card is local time, so a UTC bucket put a 02:00 local
 * check on the previous bar and labelled a "today" that the reader had already left. The check
 * quota's own day is still the UTC day — that reset is shown separately, in local time, by the
 * allowance card, so the two are labelled rather than silently reconciled.
 *
 * Runner: Node built-in `node --test` (zero dependencies) — M4-19/X-06 convention.
 */
import { DRAFT_VERDICT_LABELS, type VerdictLabel } from '../boundary/check-boundary.ts';
import { DAY_MS } from '../boundary/history-store.ts';
import { CATEGORY_IDS, CATEGORY_LABELS, normaliseCategory, type CategoryId } from '../boundary/taxonomy.ts';

/** The fields the digest reads from one served history row; extra fields are ignored. */
export interface DigestEntry {
  createdAt: number;
  verdictLabel: string;
  category: string;
}

export interface DigestCategoryCount {
  id: CategoryId;
  label: string;
  count: number;
}

export interface DigestDay {
  /**
   * The instant the Sri Lanka calendar day begins — **18:30 UTC on the previous UTC day**, because
   * `Asia/Colombo` is a fixed UTC+05:30. Render it with `timeZone: "Asia/Colombo"`, never as UTC.
   */
  dayStart: number;
  count: number;
}

export interface Digest {
  windowDays: 7 | 30;
  windowStart: number;
  /** Every in-window entry, including ones with no recognised verdict label. */
  total: number;
  byVerdict: Record<VerdictLabel, number>;
  /** In-window entries whose verdict label is not in the agreed vocabulary; never counted as cleared. */
  unlabelled: number;
  /** high risk + suspicious + potentially suspicious. */
  flagged: number;
  /** `no obvious indicators` only — never includes undetermined or unlabelled. */
  cleared: number;
  undetermined: number;
  /** All five categories, count descending, ties in CATEGORY_IDS order (deterministic). */
  byCategory: DigestCategoryCount[];
  /** The leading named category, or null when nothing is classified or "Not classified" leads. */
  topCategory: CategoryId | null;
  /** Seven Sri Lanka-day buckets ending today, counts from in-window entries only. */
  perDay: DigestDay[];
  /**
   * The caller's plan retention in days, echoed for the honest retention line. There is no
   * "truncated" flag: retention (30/90/180) is never shorter than the largest window (30), and at
   * equality the window and retention cover the same open interval — nothing is silently missing.
   */
  retentionDays: number | null;
}

const VERDICT_SET: ReadonlySet<string> = new Set(DRAFT_VERDICT_LABELS);

/**
 * Sri Lanka Standard Time is a fixed UTC+05:30 with no daylight saving (the last shift was in 2006),
 * so a constant offset is exact here — no timezone database in the browser, no locale data in tests.
 */
export const SRI_LANKA_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** The instant the Sri Lanka calendar day containing `timestamp` began. */
export function sriLankaDayStart(timestamp: number): number {
  return Math.floor((timestamp + SRI_LANKA_OFFSET_MS) / DAY_MS) * DAY_MS - SRI_LANKA_OFFSET_MS;
}

/** Build one digest. `retentionDays` is the caller's current plan retention, or null when unknown. */
export function buildDigest(
  entries: readonly DigestEntry[],
  now: number,
  windowDays: 7 | 30,
  retentionDays: number | null,
): Digest {
  const windowStart = now - windowDays * DAY_MS;
  const byVerdict = Object.fromEntries(DRAFT_VERDICT_LABELS.map((label) => [label, 0])) as Record<VerdictLabel, number>;
  const counts = new Map<CategoryId, number>(CATEGORY_IDS.map((id) => [id, 0]));
  const todayStart = sriLankaDayStart(now);
  const perDay: DigestDay[] = Array.from({ length: 7 }, (_, index) => ({
    dayStart: todayStart - (6 - index) * DAY_MS,
    count: 0,
  }));

  let total = 0;
  let unlabelled = 0;
  for (const entry of entries) {
    if (!Number.isFinite(entry.createdAt) || entry.createdAt <= windowStart || entry.createdAt > now) continue;
    total += 1;
    if (VERDICT_SET.has(entry.verdictLabel)) byVerdict[entry.verdictLabel as VerdictLabel] += 1;
    else unlabelled += 1;
    const category = normaliseCategory(entry.category);
    counts.set(category, (counts.get(category) ?? 0) + 1);
    const dayIndex = Math.floor((entry.createdAt - perDay[0].dayStart) / DAY_MS);
    if (dayIndex >= 0 && dayIndex < perDay.length) perDay[dayIndex].count += 1;
  }

  const byCategory: DigestCategoryCount[] = CATEGORY_IDS
    .map((id) => ({ id, label: CATEGORY_LABELS[id], count: counts.get(id) ?? 0 }))
    .sort((a, b) => b.count - a.count || CATEGORY_IDS.indexOf(a.id) - CATEGORY_IDS.indexOf(b.id));

  const lead = byCategory[0];
  return {
    windowDays,
    windowStart,
    total,
    byVerdict,
    unlabelled,
    flagged: byVerdict['high risk'] + byVerdict.suspicious + byVerdict['potentially suspicious'],
    cleared: byVerdict['no obvious indicators'],
    undetermined: byVerdict.undetermined,
    byCategory,
    topCategory: lead.count > 0 && lead.id !== 'unknown_other' ? lead.id : null,
    perDay,
    retentionDays,
  };
}
