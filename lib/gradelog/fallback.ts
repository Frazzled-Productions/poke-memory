/**
 * Pure fallback-base selection and IDB/localStorage store reconciliation for
 * the grade log (#2336).
 *
 * When a one-off IndexedDB write fails, the grade log falls back to
 * localStorage. These helpers ensure:
 *  1. The fallback write preserves the prior IDB (or in-memory) log instead of
 *     overwriting localStorage with only the newly appended entry.
 *  2. Deletions (`removeGradeEntry`) record `occurredAt` tombstones and
 *     deliberate replacements (`saveGradeLog`) mark the fallback authoritative,
 *     so stale IndexedDB rows never resurrect undone or replaced grades on
 *     reload.
 *  3. Once IndexedDB becomes available again (e.g. after a reload), entries
 *     written to localStorage during fallback are reconciled with IndexedDB
 *     via a tombstone-aware multiset join keyed by entry identity so neither
 *     store's grades are lost, even when two grades share the same millisecond
 *     timestamp.
 */

import type { GradeLog, GradeLogEntry } from "./persistence";

export type GradeLogFallbackRecord = {
  /** Persisted fallback log entries. */
  readonly entries: GradeLog;
  /** `occurredAt` timestamps removed via `removeGradeEntry` while IDB failed. */
  readonly tombstones: readonly number[];
  /** True when a deliberate full replacement (`saveGradeLog`) supersedes stale IDB. */
  readonly authoritative: boolean;
  /**
   * Optional unique token identifying the `saveGradeLog` replacement that
   * created an authoritative fallback, preserved across subsequent fallback
   * appends/removals so a healthy tab can tell whether an authoritative
   * localStorage write built on a replacement it already applied to IDB.
   */
  readonly replacementId?: string;
};

export type FallbackUpdateMeta = {
  readonly removedOccurredAt?: number;
  readonly addedOccurredAt?: number;
};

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

function normalizeFallback(
  lsFallback: GradeLogFallbackRecord | GradeLog | null,
): GradeLogFallbackRecord | null {
  if (lsFallback === null) return null;
  if (Array.isArray(lsFallback)) {
    return { entries: lsFallback, tombstones: [], authoritative: false };
  }
  return lsFallback;
}

/**
 * Reconciles the IndexedDB copy (`idbLog`) with an optional localStorage
 * fallback copy (`lsFallback`).
 *
 * - When `lsFallback` is `null`, returns `idbLog` as-is.
 * - When `lsFallback.authoritative` is true (a fallback `saveGradeLog`
 *   replacement), `lsFallback.entries` supersedes any stale IndexedDB copy.
 * - Otherwise filters out any `idbLog` entries whose `occurredAt` appears in
 *   `lsFallback.tombstones`, then computes a multiset join preserving
 *   `max(count_idb_filtered, count_ls)` per distinct entry identity, sorted by
 *   `occurredAt` ascending.
 */
export function reconcileGradeLogStores(
  idbLog: GradeLog,
  lsFallback: GradeLogFallbackRecord | GradeLog | null,
): GradeLog {
  const record = normalizeFallback(lsFallback);
  if (record === null) return idbLog;
  if (record.authoritative) {
    return record.entries;
  }

  const tombstones = record.tombstones.length > 0 ? new Set(record.tombstones) : null;
  const liveIdb = tombstones
    ? idbLog.filter((entry) => !tombstones.has(entry.occurredAt))
    : idbLog;
  const liveLs = tombstones
    ? record.entries.filter((entry) => !tombstones.has(entry.occurredAt))
    : record.entries;

  if (liveLs.length === 0) return liveIdb;
  if (liveIdb.length === 0) return liveLs;

  const idbCounts = new Map<string, number>();
  for (const entry of liveIdb) {
    const key = entryIdentityKey(entry);
    idbCounts.set(key, (idbCounts.get(key) ?? 0) + 1);
  }

  const merged = liveIdb.slice();
  const seenInLs = new Map<string, number>();
  let added = false;
  for (const entry of liveLs) {
    const key = entryIdentityKey(entry);
    const seen = (seenInLs.get(key) ?? 0) + 1;
    seenInLs.set(key, seen);
    if (seen > (idbCounts.get(key) ?? 0)) {
      merged.push(entry);
      added = true;
    }
  }

  if (!added) return liveIdb;
  return merged.sort((a, b) => a.occurredAt - b.occurredAt);
}

/**
 * Chooses the best available base log when an atomic IDB mutation falls back
 * to localStorage:
 *  1. If the IDB transaction already read `idbSnapshot` before failing,
 *     reconcile it with any existing `lsRecord` so prior IDB history and any
 *     fallback deletions/replacements both survive.
 *  2. Else if `lsRecord` is already present (this page is already running in
 *     localStorage fallback mode), trust `lsRecord.entries`.
 *  3. Else if `cachedLog` holds the last known log on this page (IDB failed
 *     before reading), use `cachedLog`.
 *  4. Otherwise start from `[]`.
 */
export function resolveFallbackBase(input: {
  readonly idbSnapshot: GradeLog | null;
  readonly cachedLog: GradeLog | null;
  readonly lsRecord: GradeLogFallbackRecord | null;
}): GradeLog {
  if (input.idbSnapshot !== null) {
    return reconcileGradeLogStores(input.idbSnapshot, input.lsRecord);
  }
  if (input.lsRecord !== null) {
    return input.lsRecord.entries;
  }
  return input.cachedLog ?? [];
}

/**
 * Builds the next `GradeLogFallbackRecord` to persist to localStorage,
 * preserving prior tombstones and authoritative state while recording any
 * newly removed or re-added `occurredAt` timestamp.
 */
export function buildNextFallbackRecord(
  entries: GradeLog,
  previous: GradeLogFallbackRecord | null,
  meta?: FallbackUpdateMeta,
): GradeLogFallbackRecord {
  const tombstoneSet = new Set<number>(previous?.tombstones ?? []);
  if (meta?.removedOccurredAt !== undefined) {
    tombstoneSet.add(meta.removedOccurredAt);
  }
  if (meta?.addedOccurredAt !== undefined) {
    tombstoneSet.delete(meta.addedOccurredAt);
  }
  return {
    entries,
    tombstones: Array.from(tombstoneSet).sort((a, b) => a - b),
    authoritative: previous?.authoritative ?? false,
    ...(previous?.replacementId !== undefined ? { replacementId: previous.replacementId } : {}),
  };
}

/**
 * Reconciles a committed IDB log (`committedIdbLog`) against a concurrent
 * localStorage fallback (`concurrentLs`) written while the IDB commit was in
 * flight (#2336).
 *
 * - If `concurrentLs` is non-authoritative (ordinary fallback) OR `appliedBefore`
 *   already applied the same authoritative replacement to IDB
 *   (`appliedBefore.authoritative && appliedBefore.replacementId === concurrentLs.replacementId`),
 *   compute a tombstone-aware multiset join (applying any
 *   `committedMeta.removedOccurredAt` deletion to both tombstones and entries)
 *   so both tabs' writes and deletions survive without resurrecting undone
 *   entries on reload.
 * - Otherwise `concurrentLs` represents a newer authoritative replacement that
 *   arrived while this commit was in flight: keep its authority over stale IDB
 *   rows, while preserving any entry newly appended by this commit
 *   (`committedMeta.addedOccurredAt`, if not tombstoned by `concurrentLs`) and
 *   honouring any `committedMeta.removedOccurredAt` deletion.
 */
export function reconcileConcurrentFallback(input: {
  readonly committedIdbLog: GradeLog;
  readonly appliedBefore: GradeLogFallbackRecord | null;
  readonly concurrentLs: GradeLogFallbackRecord;
  readonly committedMeta?: FallbackUpdateMeta;
}): GradeLogFallbackRecord {
  const { committedIdbLog, appliedBefore, concurrentLs, committedMeta } = input;
  const removed = committedMeta?.removedOccurredAt;
  const tombstoneSet = new Set<number>(concurrentLs.tombstones);
  if (removed !== undefined) {
    tombstoneSet.add(removed);
  }
  const tombstones = Array.from(tombstoneSet).sort((a, b) => a - b);
  const filteredEntries =
    removed !== undefined
      ? concurrentLs.entries.filter((e) => e.occurredAt !== removed)
      : concurrentLs.entries;
  const sameReplacement =
    appliedBefore !== null &&
    appliedBefore.authoritative &&
    appliedBefore.replacementId === concurrentLs.replacementId;

  if (!concurrentLs.authoritative || sameReplacement) {
    const merged = reconcileGradeLogStores(committedIdbLog, {
      entries: filteredEntries,
      tombstones,
      authoritative: false,
    });
    return {
      entries: merged,
      tombstones,
      authoritative: false,
    };
  }

  const added = committedMeta?.addedOccurredAt;
  const addedEntries =
    added !== undefined && !tombstoneSet.has(added)
      ? committedIdbLog.filter((e) => e.occurredAt === added)
      : [];
  const merged =
    addedEntries.length > 0
      ? reconcileGradeLogStores(addedEntries, {
          entries: filteredEntries,
          tombstones,
          authoritative: false,
        })
      : filteredEntries;
  return {
    entries: merged,
    tombstones,
    authoritative: true,
    ...(concurrentLs.replacementId !== undefined
      ? { replacementId: concurrentLs.replacementId }
      : {}),
  };
}
