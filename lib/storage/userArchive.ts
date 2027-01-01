/**
 * Per-user local-state archive for multi-account isolation (#1712).
 *
 * When a different user signs in on the same device, the outgoing user's full
 * local state is serialised into a single JSON blob stored under
 * `poke-memory:user-archive:<userId>`. If the same user returns later, the
 * blob is deserialised and their keys are restored so they continue where they
 * left off.
 *
 * MUST-ARCHIVE keys (per-owner):
 *   review-session:v1    (IDB-backed)
 *   grade-log:v1         (IDB-backed)
 *   streak:v1
 *   sync-status:v1       (incl. ownerUserId + cursors)
 *   pending-grade-queue:v1 (LS + IDB)
 *   settings:v1
 *   settings:last-pushed:v1
 *   daily-summary:v1
 *   has-mastered:v2              (derived - clear on restore rather than archive)
 *   mastered-count-by-locale:v1  (derived - clear on restore)
 *   due-count-by-locale:v1       (derived - clear on restore)
 *   has-history-by-locale:v1     (derived - clear on restore)
 *   poke-memory:mt-banner-dismissed:<locale>  (scanned by prefix)
 *
 * DO NOT archive (device-level):
 *   superuser, superuser:flags:v1, last-seen-version:v1,
 *   storage-persist-requested:v1, session-active, offline-downloaded-at,
 *   offline-manifest:v1, pokedex-sort:v1, client-salt:v1, card-revealed,
 *   qa-seed-active, user-archive:* (the archive keys themselves),
 *   IDB MIGRATION_FLAG_KEY.
 */

import { idbTryDelete, idbTryGet, idbTryPut } from "@/lib/idb/db";
import {
  KEY_REVIEW_SESSION,
  KEY_GRADE_LOG,
  KEY_STREAK,
  KEY_SYNC_STATUS,
  KEY_PENDING_GRADE_QUEUE,
  KEY_SETTINGS,
  KEY_SETTINGS_LAST_PUSHED,
  KEY_DAILY_SUMMARY,
  KEY_HAS_MASTERED,
  KEY_MASTERED_COUNT_BY_LOCALE,
  KEY_DUE_COUNT_BY_LOCALE,
  KEY_HAS_HISTORY_BY_LOCALE,
  KEY_HELD_GRADE_PREFIX,
  userArchiveKey,
} from "@/lib/storage/keys";

/** localStorage keys that hold per-user state and must be snapshotted into the archive. */
const LS_ARCHIVE_KEYS = [
  KEY_REVIEW_SESSION,   // fallback only - primary is IDB, but include for completeness
  KEY_GRADE_LOG,        // fallback only
  KEY_STREAK,
  KEY_SYNC_STATUS,
  KEY_PENDING_GRADE_QUEUE,
  KEY_SETTINGS,
  KEY_SETTINGS_LAST_PUSHED,
  KEY_DAILY_SUMMARY,
  KEY_HAS_MASTERED,
  KEY_MASTERED_COUNT_BY_LOCALE,
  KEY_DUE_COUNT_BY_LOCALE,
  KEY_HAS_HISTORY_BY_LOCALE,
] as const;

/** IDB keys that hold per-user state and must be snapshotted. */
const IDB_ARCHIVE_KEYS = [
  KEY_REVIEW_SESSION,
  KEY_GRADE_LOG,
  KEY_PENDING_GRADE_QUEUE,
] as const;

const MT_BANNER_PREFIX = "poke-memory:mt-banner-dismissed";

type ArchiveBlob = {
  /** Version tag - increment if the shape changes to allow forward-compat guards. */
  v: 1;
  ls: Record<string, string>;
  idb: Record<string, string>;
};

/**
 * Snapshot the current user's full local state into a single JSON blob stored
 * under `poke-memory:user-archive:<userId>`, in localStorage or, when it does not
 * fit there, in IndexedDB (#2214).
 *
 * Returns whether everything was read and kept. The originals are deleted next, and
 * grades not yet pushed exist nowhere else.
 */
export async function archiveUserData(userId: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    const ls = window.localStorage;
    const lsData: Record<string, string> = {};

    // Snapshot fixed per-user LS keys.
    for (const key of LS_ARCHIVE_KEYS) {
      const val = ls.getItem(key);
      if (val !== null) lsData[key] = val;
    }

    // Snapshot dynamic keys (scan by prefix): MT-banner dismissals and held grades.
    for (let i = 0; i < ls.length; i++) {
      const key = ls.key(i);
      // Also the per-tab held-grade copies (#2052): they belong to this user and
      // must not stay behind for the next account to inherit.
      if (
        key !== null &&
        (key.startsWith(MT_BANNER_PREFIX) || key.startsWith(KEY_HELD_GRADE_PREFIX))
      ) {
        const val = ls.getItem(key);
        if (val !== null) lsData[key] = val;
      }
    }

    // Snapshot IDB keys in parallel. idbTryGet, because the originals are deleted
    // next: one failed read must not leave the cards out of the archive.
    const idbValues = await Promise.all(
      IDB_ARCHIVE_KEYS.map(async (key) => ({ key, read: await idbTryGet(key) })),
    );
    const idbData: Record<string, string> = {};
    for (const { key, read } of idbValues) {
      // A database that does not open or holds a corrupt non-string record may
      // still hold recoverable data. Refuse to create an incomplete archive so
      // account switching never deletes originals. Only a browser with no
      // IndexedDB has nothing there.
      if (
        read.status === "failed" ||
        read.status === "corrupt" ||
        (read.status === "unavailable" && typeof indexedDB !== "undefined")
      ) {
        return false;
      }
      if (read.status === "ok" && read.value !== null) idbData[key] = read.value;
    }

    const blob: ArchiveBlob = { v: 1, ls: lsData, idb: idbData };
    const archiveKey = userArchiveKey(userId);
    const json = JSON.stringify(blob);
    try {
      ls.setItem(archiveKey, json);
      return true;
    } catch {
      // Too big for localStorage. An older archive there would be restored first.
      if (!(await idbTryPut(archiveKey, json))) return false;
      ls.removeItem(archiveKey);
      return true;
    }
  } catch (e) {
    console.warn("[userArchive] archiveUserData failed:", e);
    return false;
  }
}

/**
 * Restore a previously-archived user's local state from the per-user blob.
 *
 * If no archive exists for the user, this is a no-op - the local storage will
 * be clean (just cleared by the switch guard) and `pullAndMerge` will populate
 * it from cloud.
 *
 * Returns whether an archive was found and every key is back. The archive stays: the caller drops it with
 * `dropArchive` once the switch can no longer be cut off and need it again. A session or grade log IndexedDB
 * refuses goes to localStorage, where a page without IndexedDB reads it.
 *
 * After restore, dispatches synthetic StorageEvents for KEY_REVIEW_SESSION and
 * KEY_GRADE_LOG so same-tab subscribers (Stats / Pasture / NavLinks) react to
 * the restored data without a full reload.
 */
export async function restoreUserData(userId: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    const ls = window.localStorage;
    const archiveKey = userArchiveKey(userId);
    let raw = ls.getItem(archiveKey);
    if (raw === null) {
      const read = await idbTryGet(archiveKey);
      raw = read.status === "ok" ? read.value : null;
    }
    // No archive, a fresh start for this user here, or one that could not be read just
    // now. Either way there is nothing to drop.
    if (raw === null) return false;

    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      (parsed as ArchiveBlob).v !== 1
    ) {
      console.warn("[userArchive] restoreUserData: malformed archive blob, ignoring");
      return false;
    }
    const blob = parsed as ArchiveBlob;

    let complete = true;
    const toLocalStorage = (key: string, val: string) => {
      try {
        ls.setItem(key, val);
      } catch {
        // Quota - skip this key but keep restoring others.
        complete = false;
      }
    };
    for (const [key, val] of Object.entries(blob.ls)) toLocalStorage(key, val);

    await Promise.all(
      Object.entries(blob.idb).map(async ([key, val]) => {
        // The queue's IndexedDB copy is in another format, for the service worker.
        if (!(await idbTryPut(key, val)) && key !== KEY_PENDING_GRADE_QUEUE) toLocalStorage(key, val);
      }),
    );

    // Notify same-tab subscribers of the restored data.
    try {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY_REVIEW_SESSION }));
      window.dispatchEvent(new StorageEvent("storage", { key: KEY_GRADE_LOG }));
    } catch {
      // Older browsers / non-standard envs.
    }
    return complete;
  } catch (e) {
    console.warn("[userArchive] restoreUserData failed (non-fatal):", e);
    return false;
  }
}

/** Removes a user's archive once it is back on the device, wherever it was kept. */
export async function dropArchive(userId: string): Promise<void> {
  try {
    window.localStorage.removeItem(userArchiveKey(userId));
  } catch {
    // localStorage inaccessible: nothing was kept there.
  }
  await idbTryDelete([userArchiveKey(userId)]);
}

/** Deletes every archive kept in IndexedDB, when an account is erased. */
export async function clearIdbArchives(): Promise<boolean> {
  if (typeof window === "undefined" || typeof IDBKeyRange === "undefined") return true;
  const prefix = userArchiveKey("");
  return idbTryDelete([IDBKeyRange.bound(prefix, `${prefix}\uffff`)]);
}

/**
 * Clears the IDB pending-grade queue for the outgoing user after archiving,
 * so the service worker does not replay grades under the wrong session cookie.
 * The LS copy is handled by the main clear step in guardAccountSwitch.
 * Returns whether it is gone.
 */
export async function clearIdbPendingQueue(): Promise<boolean> {
  return idbTryDelete([KEY_PENDING_GRADE_QUEUE]);
}

/**
 * Deletes the outgoing user's IDB-primary stores (review session + grade log)
 * on a confirmed user switch. Without this, the incoming user inherits the
 * outgoing user's session: loadSession reads IDB first, so callback-complete
 * treats the leftover data as the incoming user's "local" state and pushes it
 * into their cloud account on an empty-cloud first sign-in (#1850 - the #1712
 * cross-account blending class). The LS fallback copies are wiped by
 * wipeUserLocalStorage in guardAccountSwitch.
 *
 * Deliberately does NOT delete MIGRATION_FLAG_KEY: the migration flag is
 * device-level (see the header above). Keeping it set also prevents a
 * re-triggered LS-to-IDB migration from racing restoreUserData and
 * overwriting a restored IDB value with a stale LS fallback.
 *
 * Dispatches a synthetic StorageEvent keyed to KEY_GRADE_LOG unconditionally
 * (#1978 review fix), independent of whatever `restoreUserData` does next.
 * Without this, a switch to an incoming user with NO local archive and a
 * cloud grade log the same length as the (now-empty) local one never fires
 * `saveGradeLog` inside the following `pullAndMerge`, so nothing invalidates
 * `useSpeciesMasteryDate`'s module-level cache - the outgoing user's derived
 * mastery dates would keep rendering under the incoming user's session.
 *
 * Returns whether both are gone.
 */
export async function clearIdbUserData(): Promise<boolean> {
  const cleared = await idbTryDelete([KEY_REVIEW_SESSION, KEY_GRADE_LOG]);

  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY_GRADE_LOG }));
    } catch {
      // Older browsers / non-standard envs without a StorageEvent constructor.
    }
  }
  return cleared;
}
