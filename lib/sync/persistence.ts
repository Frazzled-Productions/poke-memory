import { pageIsStale, storedOwner, switchUnderWay } from "@/lib/sync/deviceOwner";
import type { ReviewableCard } from "@/lib/review/session";
import {
  KEY_ACTIVE_OWNER,
  KEY_SYNC_STATUS,
  KEY_PENDING_GRADE_QUEUE,
  userArchiveKey,
} from "@/lib/storage/keys";
import { readLocalStorage } from "@/lib/storage/readLocalStorage";
import { writeLocalStorage } from "@/lib/storage/writeLocalStorage";
import { idbTryUpdate } from "@/lib/idb/db";
import {
  mergeArchiveValue,
  pruneAcknowledgedArchiveBlobRaw,
  pruneAcknowledgedCloudRowsRaw,
  replaceOwnerCloudRowsRaw,
} from "@/lib/storage/archiveMerge";
import { toCloudRows } from "@/lib/sync/cloud";

// Re-export from structuralError.ts so callers that already import from
// persistence.ts do not need to change their imports (#1358 FIX 1).
export {
  markStructuralSyncError,
  clearStructuralSyncError,
  getStructuralSyncError,
} from "@/lib/sync/structuralError";

export const STORAGE_KEY = KEY_SYNC_STATUS;
/**
 * localStorage key for the persisted pending-grade queue (#893).
 *
 * Stores the exact set of `ReviewableCard` objects that `usePerGradeSync` has
 * not yet successfully pushed to the cloud. Written on every debounce cycle
 * (with a trailing debounce so rapid grading does not thrash storage) and
 * cleared after a fully-successful drain so stale data does not accumulate.
 *
 * Only written when a real (non-superuser) session is active - a null
 * client/userId in `usePerGradeSync` causes the queue to be cleared rather
 * than persisted, ensuring a QA session never leaves fake state behind.
 */
export const PENDING_QUEUE_KEY = KEY_PENDING_GRADE_QUEUE;

export type SyncStatus = {
  lastPushAt: string | null;
  lastPushFailed: boolean;
  lastPushAttemptAt: string | null;
  /** Number of cards that failed the unload safety-net push. null = full-session failure or legacy record. */
  failedCardCount: number | null;
  /** ISO timestamp of the last successful background pull of card_reviews. Stored from server updated_at to avoid clock-skew. */
  lastPullAt: string | null;
  /** ISO timestamp of the last user_settings row this device applied (server updated_at). Tracked separately because settings live in a different table from cards and have an independent write cadence (#572). */
  lastSettingsPullAt: string | null;
  /** ISO timestamp of the `user_settings.last_reset_at` this device has already reconciled. When cloud advances this past the local value, `pullAndMerge` calls `clearLocalProgress` before merging - that's how stale local stops resurrecting deleted rows (#576). Null = never seen a reset on this device. */
  lastSeenResetAt: string | null;
  /**
   * SQLSTATE code of a structural (non-transient) error on the card_reviews
   * primary sync path (#1358). Set immediately on detection; never set by the
   * auxiliary legs (pushSettings, pushStreak, pushGradeLog, pushRegionalPrefs).
   * Non-null means retrying is pointless - the error signals a deploy/schema
   * mismatch (e.g. 42P10: ON CONFLICT column list does not match any unique
   * constraint). Only cleared when a push subsequently succeeds (structural
   * fixes require a deploy, not a user action).
   */
  structuralSyncError: string | null;
  /**
   * The account user id of the user whose data currently occupies local
   * storage on this device. null = guest/never-signed-in. Written by
   * guardAccountSwitch before the app sees a signed-in user, kept by a progress
   * reset, and removed with the account.
   *
   * Used by guardAccountSwitch (#1712) to detect when a different user signs
   * in and trigger the archive/restore cycle before pullAndMerge runs.
   *
   * A page checks it before every save and send: lib/sync/deviceOwner.ts.
   */
  ownerUserId: string | null;
  /**
   * True while the owner is recorded but a guest's progress on this device is not
   * yet known to be theirs: `ownerUserId` is written as soon as someone signs in,
   * and this goes once the sign-in page or a whole pull has dealt with the cards.
   */
  claimPending?: boolean;
  /**
   * True when an earlier archive restore for `ownerUserId` was only partial
   * (e.g. quota prevented writing a key), so the next load or account switch
   * must check IndexedDB as well as localStorage for the leftover archive (#2479).
   */
  archiveRestorePending?: boolean;
};

const ZERO: SyncStatus = {
  lastPushAt: null,
  lastPushFailed: false,
  lastPushAttemptAt: null,
  failedCardCount: null,
  lastPullAt: null,
  lastSettingsPullAt: null,
  lastSeenResetAt: null,
  structuralSyncError: null,
  ownerUserId: null,
};

export function loadSyncStatus(): SyncStatus {
  return readLocalStorage(STORAGE_KEY, parseSyncStatus, ZERO);
}

function parseSyncStatus(raw: string): SyncStatus {
  const parsed = JSON.parse(raw) as unknown;
  if (typeof parsed !== "object" || parsed === null) return ZERO;
  const obj = parsed as Record<string, unknown>;
  return {
    lastPushAt: typeof obj.lastPushAt === "string" ? obj.lastPushAt : null,
    lastPushFailed: typeof obj.lastPushFailed === "boolean" ? obj.lastPushFailed : false,
    lastPushAttemptAt: typeof obj.lastPushAttemptAt === "string" ? obj.lastPushAttemptAt : null,
    failedCardCount: Number.isInteger(obj.failedCardCount) && (obj.failedCardCount as number) >= 0 ? obj.failedCardCount as number : null,
    lastPullAt: typeof obj.lastPullAt === "string" ? obj.lastPullAt : null,
    lastSettingsPullAt: typeof obj.lastSettingsPullAt === "string" ? obj.lastSettingsPullAt : null,
    lastSeenResetAt: typeof obj.lastSeenResetAt === "string" ? obj.lastSeenResetAt : null,
    structuralSyncError: typeof obj.structuralSyncError === "string" ? obj.structuralSyncError : null,
    ownerUserId: typeof obj.ownerUserId === "string" ? obj.ownerUserId : null,
    ...(obj.claimPending === true && { claimPending: true }),
    ...(obj.archiveRestorePending === true && { archiveRestorePending: true }),
  };
}

/**
 * Record a successful push. Clears lastPushFailed and stamps lastPushAt.
 * Call this inside the success branch of ANY push path (card_reviews or
 * auxiliary legs) so the Stats page "Last synced" indicator stays current.
 *
 * Semantics notes (#473):
 * - `failedCardCount` is intentionally left as-is on success. `useRetryPush`
 *   reads `lastPushFailed` and `failedCardCount` jointly, so a stale
 *   `failedCardCount` value is shadowed by `lastPushFailed: false`. Any future
 *   UI that reads `failedCardCount` directly must also gate on
 *   `lastPushFailed` to avoid showing a phantom failure count.
 * - `usePerGradeSync` stamps `lastPushAt` on *any-success*
 *   (`results.some(r => r.ok)`), not all-success. The "any progress is
 *   progress" semantic is deliberate - a partial-success debounced push still
 *   moved the cloud forward - and differs from the unload path, which flags
 *   failure whenever `failedCardCount > 0`.
 * - `structuralSyncError` is deliberately NOT cleared here. A successful
 *   auxiliary-leg push (pushSettings, pushStreak, etc.) during a live 42P10
 *   incident must not clear the card_reviews structural banner - that would
 *   cause a false-clear flicker. Only a successful card_reviews push clears
 *   it, via clearStructuralSyncError in pushSingleCard / pushSession (#1358
 *   FIX 2). The Stats page banner correctly reads structuralSyncError from
 *   the SyncStatus record, so clearing the generic failed flag here does not
 *   hide the structural banner.
 */
export function markPushSucceeded(at = new Date().toISOString()): void {
  const current = loadSyncStatus();
  saveSyncStatus({ ...current, lastPushAt: at, lastPushFailed: false });
}

/**
 * Record a persistent push failure. Sets lastPushFailed and stamps
 * lastPushAttemptAt so the Stats page banner renders. Called by the per-grade
 * path after N consecutive all-failure drains (#606).
 *
 * Intentionally does not clear lastPushAt - the last successful sync timestamp
 * should remain visible until the user retries.
 */
export function markPushFailed(failedCardCount: number, at = new Date().toISOString()): void {
  const current = loadSyncStatus();
  saveSyncStatus({
    ...current,
    lastPushAttemptAt: at,
    lastPushFailed: true,
    failedCardCount,
  });
}

// markStructuralSyncError, clearStructuralSyncError, and getStructuralSyncError
// are re-exported from structuralError.ts above. Their implementations live
// there so cloud.ts can import them without creating a circular dependency
// through this module (#1358 FIX 1).

export function saveSyncStatus(status: SyncStatus): void {
  if (typeof window === "undefined") return;
  // writeLocalStorage handles SSR guard + try/catch. The StorageEvent dispatch
  // is kept explicit here because it re-reads the key after the write (so
  // newValue is always the serialised-and-stored form, not the pre-serialisation
  // value) - a deliberately defensive convention in the sync layer.
  writeLocalStorage(STORAGE_KEY, status);

  // Same-tab subscribers (useLocalStorageKey) require a synthetic StorageEvent - 
  // the browser only fires the native event in *other* tabs. Centralising the
  // dispatch here means every writer satisfies the invariant without remembering
  // it explicitly. Mirrors the saveSession pattern in lib/review/persistence.ts.
  try {
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: STORAGE_KEY,
        storageArea: window.localStorage,
        newValue: window.localStorage.getItem(STORAGE_KEY),
      }),
    );
  } catch {
    // Older browsers / non-standard envs without a StorageEvent constructor.
    // The native cross-tab event still fires; same-tab callers can fall back
    // to polling if they need to.
  }
}

// ─── Persisted pending-grade queue (#893, #1054) ──────────────────────────────
//
// `usePerGradeSync` writes the in-memory `pendingQueueRef` here on every
// debounce cycle so that the exact failed-card set survives a tab force-kill.
// The key is cleared after a fully-successful drain and is never written during
// a superuser session (null client/userId → clear instead of persist).
//
// The queue is mirrored to IndexedDB (#1054) so the service worker can read it
// during a Background Sync event. Service workers cannot access localStorage,
// so `savePendingQueue` writes to both stores and `clearPendingQueue` clears
// both. The IDB write is fire-and-forget (async, best-effort).

/**
 * Loads the persisted pending-grade queue from localStorage.
 * Returns an empty array when the key is absent, malformed, or not an array.
 * Individual entries that are not plain objects are dropped rather than
 * rejecting the whole array - partial corruption is better than total loss.
 */
export function loadPendingQueue(): ReviewableCard[] {
  return readLocalStorage(PENDING_QUEUE_KEY, parsePendingQueue, []);
}

function parsePendingQueue(raw: string): ReviewableCard[] {
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  // Keep only entries that look like ReviewableCard. Validate the minimum
  // fields needed to push a card via pushSingleCard: `id` (dedup key),
  // `cardType` and `subjectKey` (the DB primary key alongside user_id), and
  // `state` (the FSRS payload). Entries missing any of these are dropped
  // rather than rejecting the whole array - partial corruption is better
  // than total loss. A full schema validation is intentionally omitted;
  // the data was written by this app so the risk is malformed storage,
  // not adversarial input.
  return parsed.filter(
    (item): item is ReviewableCard =>
      typeof item === "object" &&
      item !== null &&
      "id" in item &&
      "cardType" in item &&
      typeof (item as Record<string, unknown>).cardType === "string" &&
      "subjectKey" in item &&
      typeof (item as Record<string, unknown>).subjectKey === "string" &&
      "state" in item &&
      typeof (item as Record<string, unknown>).state === "object" &&
      (item as Record<string, unknown>).state !== null,
  );
}

/**
 * Mirrors the active device owner ID into IndexedDB so the service worker's
 * Background Sync replay can send only the active owner's pending grades
 * without accessing `localStorage` (#2479). Checks authoritative device
 * ownership (`switchUnderWay() === null && storedOwner() === ownerUserId`)
 * rather than `pageIsStale()` so a tab that just completed an account switch
 * can update the mirror before reloading while stale tabs can never overwrite
 * it. Best-effort; no-ops in SSR or browsers without IndexedDB.
 */
export async function mirrorActiveOwnerToIdb(ownerUserId: string): Promise<void> {
  if (
    typeof window === "undefined" ||
    typeof indexedDB === "undefined" ||
    switchUnderWay() !== null ||
    storedOwner() !== ownerUserId
  ) {
    return;
  }
  await idbTryUpdate<void>(KEY_ACTIVE_OWNER, (current) => {
    if (switchUnderWay() !== null || storedOwner() !== ownerUserId) {
      return { action: "abort", result: undefined };
    }
    if (current === ownerUserId) return { action: "keep", result: undefined };
    return { action: "put", value: ownerUserId, result: undefined };
  });
}

let unreadIdbQueueOwner: string | null = null;

/**
 * In-memory companion to `SyncStatus.archiveRestorePending` so an un-reconciled
 * IndexedDB pending queue stays merge-only in this tab even if `localStorage`
 * quota prevented persisting the status hint (#2479).
 */
export function setUnreadIdbQueueOwner(userId: string | null): void {
  unreadIdbQueueOwner = userId;
}

function hasUnreadIdbQueue(status: SyncStatus): boolean {
  return (
    status.archiveRestorePending === true ||
    (unreadIdbQueueOwner !== null &&
      status.ownerUserId !== null &&
      unreadIdbQueueOwner === status.ownerUserId)
  );
}

async function prunePendingArchiveQueues(
  ownerUserId: string,
  acknowledged: readonly ReviewableCard[],
): Promise<void> {
  const archiveKey = userArchiveKey(ownerUserId);
  try {
    const nextLs = pruneAcknowledgedArchiveBlobRaw(
      window.localStorage.getItem(archiveKey),
      acknowledged,
      ownerUserId,
    );
    if (nextLs !== null) {
      window.localStorage.setItem(archiveKey, nextLs);
    }
  } catch {
    // Best-effort; IndexedDB archive (if any) is pruned below.
  }
  await idbTryUpdate<void>(archiveKey, (currentArchive) => {
    if (pageIsStale()) return { action: "abort", result: undefined };
    const nextArchive = pruneAcknowledgedArchiveBlobRaw(
      currentArchive,
      acknowledged,
      ownerUserId,
    );
    if (nextArchive === null) return { action: "keep", result: undefined };
    return { action: "put", value: nextArchive, result: undefined };
  });
}

async function updateUnreadIdbQueue(
  status: SyncStatus,
  serialized: string | null,
  acknowledged?: readonly ReviewableCard[],
): Promise<void> {
  const hasAck = acknowledged !== undefined && acknowledged.length > 0;
  await idbTryUpdate<void>(PENDING_QUEUE_KEY, (currentIdb) => {
    if (pageIsStale()) return { action: "abort", result: undefined };
    const pruned = hasAck
      ? pruneAcknowledgedCloudRowsRaw(currentIdb, acknowledged, status.ownerUserId)
      : null;
    if (serialized === null) {
      if (pruned === null) return { action: "keep", result: undefined };
      return { action: "put", value: pruned, result: undefined };
    }
    const baseIdb = pruned ?? currentIdb;
    const merged = mergeArchiveValue(PENDING_QUEUE_KEY, "idb", serialized, baseIdb);
    return { action: "put", value: merged, result: undefined };
  });
  if (hasAck && status.ownerUserId !== null && !pageIsStale()) {
    await prunePendingArchiveQueues(status.ownerUserId, acknowledged);
  }
}

async function replaceOwnerIdbQueue(
  ownerUserId: string | null,
  nextOwnerRowsJson: string | null,
): Promise<void> {
  await idbTryUpdate<void>(PENDING_QUEUE_KEY, (currentIdb) => {
    if (pageIsStale()) return { action: "abort", result: undefined };
    const nextRaw = replaceOwnerCloudRowsRaw(currentIdb, ownerUserId, nextOwnerRowsJson);
    if (nextRaw === null) {
      return currentIdb === null
        ? { action: "keep", result: undefined }
        : { action: "delete", result: undefined };
    }
    return { action: "put", value: nextRaw, result: undefined };
  });
}

/**
 * Persists the pending-grade queue to localStorage AND mirrors it to
 * IndexedDB. The IDB mirror is the source the service worker reads on
 * Background Sync (#1054) - service workers cannot access localStorage, so the
 * IDB copy is required for the offline-grade-replay path. Both writes are
 * best-effort; errors are swallowed so a quota-full condition never interrupts
 * the review session.
 */
export function savePendingQueue(
  queue: ReviewableCard[],
  options?: { mirrorIdb?: boolean; acknowledged?: readonly ReviewableCard[] },
): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  writeLocalStorage(PENDING_QUEUE_KEY, queue);
  if (options?.mirrorIdb === false) return Promise.resolve();
  // Mirror to IDB so the service worker can read the queue on Background Sync.
  // The IDB copy is stored as CloudRow[] (snake_case, with appTypeToDbType
  // applied) because the SW cannot import app modules and must be able to POST
  // the rows to /api/sync directly without any further transformation (#1072 B1).
  // Fire-and-forget for synchronous callers; callers that need to wait for an
  // acknowledged prune can await the returned promise.
  // Each row names its owner, so the server refuses it under another's cookie.
  const status = loadSyncStatus();
  if (status.ownerUserId !== null) {
    void mirrorActiveOwnerToIdb(status.ownerUserId);
  }
  const user_id = status.ownerUserId ?? undefined;
  const serialized = JSON.stringify(toCloudRows(queue).map((row) => ({ ...row, user_id })));
  if (hasUnreadIdbQueue(status)) {
    // An un-reconciled archive restore (e.g. after an IDB queue read or archive
    // lookup failure) means IndexedDB may still hold unread owner rows not yet
    // in localStorage. Merge atomically with existing IDB rows (pruning ONLY
    // exact acknowledged revisions when supplied) rather than replacing them (#2479).
    return updateUnreadIdbQueue(status, serialized, options?.acknowledged);
  }
  // Scope replacement writes to the active owner so any foreign-owner rows in
  // the IndexedDB mirror remain intact until their own account syncs (#2479).
  return replaceOwnerIdbQueue(status.ownerUserId, serialized);
}

/**
 * Removes ONLY the IndexedDB mirror of the pending-grade queue, keeping the
 * localStorage queue intact. Used on `pagehide` after `sendBeacon` accepts a
 * payload: the service worker should not fire a duplicate Background Sync
 * push (#1072), while the localStorage copy stays until a later pull or drain
 * confirms the server accepted the beacon (#2479).
 */
export function clearPendingQueueIdbMirror(): void {
  if (typeof window === "undefined" || pageIsStale()) return;
  const status = loadSyncStatus();
  if (hasUnreadIdbQueue(status)) return;
  void replaceOwnerIdbQueue(status.ownerUserId, null);
}

/**
 * Removes the persisted pending-grade queue from both localStorage and
 * IndexedDB. Call this after a fully-successful push so stale data does not
 * accumulate. Both deletions are best-effort.
 */
export function clearPendingQueue(
  options?: { acknowledged?: readonly ReviewableCard[] },
): Promise<void> {
  if (typeof window === "undefined" || pageIsStale()) return Promise.resolve();
  try {
    localStorage.removeItem(PENDING_QUEUE_KEY);
  } catch {
    // Best effort.
  }
  // Never wipe an un-reconciled IndexedDB queue while an archive restore is
  // still pending; unread owner rows must survive until reconciled. When exact
  // acknowledged revisions are provided, prune ONLY those revisions so unread
  // rows stay intact and acknowledged grades are not replayed (#2479).
  const status = loadSyncStatus();
  if (hasUnreadIdbQueue(status)) {
    if (!options?.acknowledged || options.acknowledged.length === 0) return Promise.resolve();
    return updateUnreadIdbQueue(status, null, options.acknowledged);
  }
  // Scope mirror clears to the active owner so foreign-owner rows survive
  // until their own sync; delete the key once zero rows remain (#2479).
  return replaceOwnerIdbQueue(status.ownerUserId, null);
}
