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
  const ownerUserId = keepOwner ? storedOwner() : null;
  // localStorage and IDB are independent subsystems. Wrap localStorage
  // in its own try/catch so that a thrown error (e.g. Safari ITP) does
  // not prevent the IDB deletes from running.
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

  // Delete all progress keys from IndexedDB atomically, bypassing any earlier
  // page-scoped IDB failure flags and retrying once on transient open/delete
  // errors (#2337). Using idbDelete here silently no-opped after an earlier
  // IDB error on the page, causing old progress to return after a reload.
  if (typeof window !== "undefined") {
    const deleted = await idbTryDelete(RESET_IDB_KEYS);
    if (deleted && typeof indexedDB !== "undefined") {
      for (const key of RESET_IDB_KEYS) idbReconnect(key);
    }
  }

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
