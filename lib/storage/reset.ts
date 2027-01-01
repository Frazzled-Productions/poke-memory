import { idbReconnect, idbTryDelete, MIGRATION_FLAG_KEY } from "@/lib/idb/db";
import {
  KEY_REVIEW_SESSION,
  KEY_GRADE_LOG,
  KEY_PENDING_GRADE_QUEUE,
} from "@/lib/storage/keys";
import { pageIsStale, storedOwner } from "@/lib/sync/deviceOwner";
import { loadSyncStatus, saveSyncStatus } from "@/lib/sync/persistence";

/** IndexedDB keys wiped by a local progress reset (single source of truth). */
export const RESET_IDB_KEYS = [
  KEY_REVIEW_SESSION,
  KEY_GRADE_LOG,
  MIGRATION_FLAG_KEY,
  KEY_PENDING_GRADE_QUEUE,
] as const;

/**
 * Pure predicate deciding which localStorage keys are cleared by a local
 * progress reset: every `poke-memory:*` key except user settings and other
 * accounts' offline archives (F56 / #1856).
 */
export function shouldClearLocalStorageKey(key: string): boolean {
  return (
    key.startsWith("poke-memory:") &&
    !key.startsWith("poke-memory:settings:") &&
    !key.startsWith("poke-memory:user-archive:")
  );
}

/**
 * Wipes localStorage + IDB stores for a guest reset. **Local-only** - does
 * not touch cloud. Signed-in callers should use
 * `resetAllProgressEverywhere` from `lib/sync/reset` instead; calling this
 * directly when authenticated leaves cloud populated and the next background
 * push from local will re-introduce stale rows (the #293 + #576
 * delete-resurrection class).
 *
 * `keepOwner` is for a reset by someone who stays signed in: what they do next is
 * still theirs, not a guest's for the next account to claim. Does nothing in a page
 * whose device has passed to another account.
 */
export async function clearLocalProgress({ keepOwner = false } = {}): Promise<void> {
  if (typeof window !== "undefined" && pageIsStale()) return;

  // Delete all progress keys from IndexedDB atomically BEFORE touching
  // localStorage or clearing device ownership (#2337). idbTryDelete bypasses
  // page-scoped IDB off-switches and retries once on transient open/delete
  // errors; if both attempts still fail, preserve localStorage + ownership and
  // throw so callers surface the failure instead of leaving old progress and
  // queued writes orphaned under a cleared owner.
  if (typeof window !== "undefined") {
    const deleted = await idbTryDelete(RESET_IDB_KEYS);
    if (!deleted) {
      throw new Error(
        "Could not clear local browser data. Close other tabs or restart your browser and try again.",
      );
    }
    if (typeof indexedDB !== "undefined") {
      for (const key of RESET_IDB_KEYS) idbReconnect(key);
    }
  }

  const ownerUserId = keepOwner ? storedOwner() : null;
  // localStorage and IDB are independent subsystems. Wrap localStorage
  // in its own try/catch so that a thrown error (e.g. Safari ITP) does
  // not block the synthetic events once IDB has been cleared.
  try {
    if (typeof window !== "undefined") {
      Object.keys(localStorage)
        .filter(shouldClearLocalStorageKey)
        .forEach((k) => localStorage.removeItem(k));
      // Also remove the primary progress keys directly so non-enumerable
      // Storage implementations (or mocks backed by a Map) cannot leave a
      // pre-reset session or queue behind for a subsequent atomic merge (#2481).
      localStorage.removeItem(SESSION_IDB_KEY);
      localStorage.removeItem(GRADE_LOG_IDB_KEY);
      localStorage.removeItem(KEY_PENDING_GRADE_QUEUE);
    }
  } catch {
    // localStorage inaccessible (e.g. Safari ITP in a third-party context).
  }
  if (ownerUserId !== null) saveSyncStatus({ ...loadSyncStatus(), ownerUserId });

  // Same-tab subscribers (Stats / Pasture / Pokédex) re-read on storage events;
  // dispatch synthetic ones keyed to both stores so they pick up the empty
  // state without a full reload. Cross-tab listeners receive a real
  // StorageEvent from localStorage.removeItem above. The grade-log dispatch
  // is the explicit delete-signal - GRADE_LOG_APPENDED_EVENT only announces
  // appends, so without this dispatch a future decoupling of the Stats grade-
  // log read from its session read would silently stop reacting to resets.
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY_REVIEW_SESSION }));
      window.dispatchEvent(new StorageEvent("storage", { key: KEY_GRADE_LOG }));
    } catch {
      // Older browsers / non-standard envs without a StorageEvent constructor.
    }
  }
}
