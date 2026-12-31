/**
 * Pure fallback-base selection and IDB/localStorage store reconciliation for
 * the grade log (#2336).
 *
 * When a one-off IndexedDB write fails, the grade log falls back to
 * localStorage. These helpers ensure:
 *  1. The fallback write preserves the prior IDB (or in-memory) log instead of
 *     overwriting localStorage with only the newly appended entry.
 *  2. Once IndexedDB becomes available again (e.g. after a reload), entries
 *     written to localStorage during fallback are reconciled with IndexedDB
 *     via a multiset join keyed by entry identity so neither store's grades
 *     are lost, even when two grades share the same millisecond timestamp.
 */

import type { GradeLog, GradeLogEntry } from "./persistence";

function entryIdentityKey(entry: GradeLogEntry): string {
  return [
    entry.occurredAt,
    entry.date,
    entry.grade,
    entry.cardType,
    entry.subjectKey ?? "",
    entry.locale ?? "",
    entry.learningStep ?? "",
    entry.stepStartedAt ?? "",
  ].join("|");
}

/**
 * Reconciles the IndexedDB copy (`idbLog`) with an optional localStorage
 * fallback copy (`lsLog`). When `lsLog` is `null` or empty (the normal steady
 * state), returns `idbLog` as-is. Otherwise computes a multiset join
 * preserving `max(count_idb, count_ls)` per distinct entry identity, sorted by
 * `occurredAt` ascending.
 */
export function reconcileGradeLogStores(
  idbLog: GradeLog,
  lsLog: GradeLog | null,
): GradeLog {
  if (lsLog === null || lsLog.length === 0) return idbLog;
  if (idbLog.length === 0) return lsLog;

  const idbCounts = new Map<string, number>();
  for (const entry of idbLog) {
    const key = entryIdentityKey(entry);
    idbCounts.set(key, (idbCounts.get(key) ?? 0) + 1);
  }

  const merged = idbLog.slice();
  const seenInLs = new Map<string, number>();
  let added = false;
  for (const entry of lsLog) {
    const key = entryIdentityKey(entry);
    const seen = (seenInLs.get(key) ?? 0) + 1;
    seenInLs.set(key, seen);
    if (seen > (idbCounts.get(key) ?? 0)) {
      merged.push(entry);
      added = true;
    }
  }

  if (!added) return idbLog;
  return merged.sort((a, b) => a.occurredAt - b.occurredAt);
}

/**
 * Chooses the best available base log when an atomic IDB mutation falls back
 * to localStorage:
 *  1. If the IDB transaction already read `idbSnapshot` before failing,
 *     reconcile it with any existing `lsLog` so prior IDB history survives.
 *  2. Else if `lsLog` is already present (this page is already running in
 *     localStorage fallback mode), trust `lsLog`.
 *  3. Else if `cachedLog` holds the last known log on this page (IDB failed
 *     before reading), use `cachedLog`.
 *  4. Otherwise start from `[]`.
 */
export function resolveFallbackBase(input: {
  readonly idbSnapshot: GradeLog | null;
  readonly cachedLog: GradeLog | null;
  readonly lsLog: GradeLog | null;
}): GradeLog {
  if (input.idbSnapshot !== null) {
    return reconcileGradeLogStores(input.idbSnapshot, input.lsLog);
  }
  if (input.lsLog !== null) {
    return input.lsLog;
  }
  return input.cachedLog ?? [];
}
