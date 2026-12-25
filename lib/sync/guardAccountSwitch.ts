/**
 * guardAccountSwitch - multi-user data isolation chokepoint (#1712).
 *
 * Called by AuthProvider BEFORE it shows a signed-in user to the rest of the app,
 * so nothing can read or push the previous account's data as the new user's: the
 * sign-in page, the pull and Practice all start from `user`.  It detects whether
 * the incoming user is the same as (or different from) whoever's data currently
 * occupies local storage, and takes the appropriate action:
 *
 *   ownerUserId === null (guest)      → pending-claim path.  Clear nothing, record
 *                                       the incoming user as owner, and mark the
 *                                       guest's progress as still to be claimed
 *                                       (callback-complete or a whole pull does).
 *
 *   ownerUserId === incomingUserId    → same user, multi-device or re-sign-in.
 *                                       No-op; merge proceeds as before.
 *
 *   ownerUserId !== incomingUserId    → different user.  Archive outgoing user's
 *                                       full local state, wipe all per-user LS
 *                                       keys (incl. settings:*) AND the
 *                                       IDB-primary review session + grade log,
 *                                       write a fresh SyncStatus stamped with
 *                                       incomingUserId and null cursors so
 *                                       pullAndMerge starts from a clean slate,
 *                                       then restore incoming user's archive, with
 *                                       its cursors, if present.
 *
 * pullAndMerge reads SyncStatus.lastPullAt/lastSettingsPullAt at startup, so
 * this function MUST complete (and the new SyncStatus must be written) before
 * pullAndMerge is invoked.  It cannot start sooner: it needs `user`.
 */

import {
  loadSyncStatus,
  saveSyncStatus,
  type SyncStatus,
} from "@/lib/sync/persistence";
import {
  archiveUserData,
  restoreUserData,
  clearIdbPendingQueue,
  clearIdbUserData,
} from "@/lib/storage/userArchive";
import {
  KEY_SETTINGS,
  KEY_SETTINGS_LAST_PUSHED,
  KEY_SYNC_STATUS,
} from "@/lib/storage/keys";
import { writeLocalStorage } from "@/lib/storage/writeLocalStorage";
import { storedOwner } from "@/lib/sync/deviceOwner";

/** Zero SyncStatus cursors for a freshly-switched user. */
function freshSyncStatus(ownerUserId: string): SyncStatus {
  return {
    lastPushAt: null,
    lastPushFailed: false,
    lastPushAttemptAt: null,
    failedCardCount: null,
    lastPullAt: null,
    lastSettingsPullAt: null,
    lastSeenResetAt: null,
    structuralSyncError: null,
    ownerUserId,
  };
}

/**
 * Removes all per-user LS keys INCLUDING settings:* (which clearLocalProgress
 * deliberately spares).  Only called on a confirmed user-switch.
 */
function wipeUserLocalStorage(): void {
  if (typeof window === "undefined") return;
  try {
    const ls = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      // Wipe all poke-memory:* EXCEPT device-level keys that must survive a
      // user switch (archive blobs stay - they are keyed per-userId and are
      // removed individually by restoreUserData when consumed).
      // We keep: superuser, superuser:flags:v1, last-seen-version:v1,
      //   storage-persist-requested:v1, session-active, offline-downloaded-at,
      //   offline-manifest:v1, pokedex-sort:v1, client-salt:v1, card-revealed,
      //   qa-seed-active, user-archive:*.
      if (
        k !== null &&
        k.startsWith("poke-memory:") &&
        !k.startsWith("poke-memory:superuser") &&
        !k.startsWith("poke-memory:last-seen-version") &&
        !k.startsWith("poke-memory:storage-persist-requested") &&
        !k.startsWith("poke-memory:session-active") &&
        !k.startsWith("poke-memory:offline-downloaded-at") &&
        !k.startsWith("poke-memory:offline-manifest") &&
        !k.startsWith("poke-memory:pokedex-sort") &&
        !k.startsWith("poke-memory:client-salt") &&
        !k.startsWith("poke-memory:card-revealed") &&
        !k.startsWith("poke-memory:qa-seed-active") &&
        !k.startsWith("poke-memory:user-archive")
      ) {
        keys.push(k);
      }
    }
    keys.forEach((k) => ls.removeItem(k));
  } catch {
    // localStorage inaccessible (e.g. Safari ITP).
  }
}

let inThisTab: Promise<unknown> = Promise.resolve();

/**
 * Runs `task` when no account switch is under way, one at a time: in every tab where
 * the browser has Web Locks, otherwise in this one. Two switches at once would
 * archive the half-cleared device over the first one's good archive.
 */
export function whenNoSwitch<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (locks) return locks.request("poke-memory:account-switch", task) as Promise<T>;
  const run = inThisTab.then(task);
  inThisTab = run.catch(() => {});
  return run;
}

/**
 * Returns true once local storage is in the correct state for `incomingUserId`
 * to merge from cloud. Returns false, with nothing cleared from localStorage and
 * the owner unchanged, when the outgoing user's data could not be archived or
 * their cards could not be deleted: the incoming user must not be signed in on top
 * of them, and grades not yet pushed exist nowhere else.
 */
export async function guardAccountSwitch(incomingUserId: string): Promise<boolean> {
  try {
    return await whenNoSwitch(() => switchTo(incomingUserId));
  } catch (e) {
    console.warn("[guardAccountSwitch] the switch failed:", e);
    return false;
  }
}

async function switchTo(incomingUserId: string): Promise<boolean> {
  const ownerUserId = storedOwner();

  // Guest path: no archive/clear needed. Recorded now, not when the first pull ends:
  // if that fails, the next account must not take this one's cards for a guest's.
  if (ownerUserId === null) {
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: incomingUserId, claimPending: true });
    return true;
  }

  // Same user: no-op.
  if (ownerUserId === incomingUserId) return true;

  // Different user: archive → clear → fresh SyncStatus → restore.
  if (!(await archiveUserData(ownerUserId))) return false;

  // Clear the IDB pending-grade queue BEFORE wiping localStorage. A Background
  // Sync event fired in the await gap between wipeUserLocalStorage (which removes
  // the LS queue) and clearIdbPendingQueue could read the IDB copy and POST A's
  // grades under B's session cookie. Clearing IDB first closes that window. (#1712)
  if (!(await clearIdbPendingQueue())) return false;

  // Delete the IDB-primary review session and grade log. Without this the
  // incoming user inherits the outgoing user's session (loadSession is
  // IDB-first; the LS wipe below cannot reach IDB), and callback-complete
  // pushes it into their cloud account on an empty-cloud first sign-in -
  // the #1712 cross-account blending class. Runs after archiveUserData (the
  // snapshot is already taken) and before restoreUserData (so a restored
  // archive is not wiped). (#1850)
  if (!(await clearIdbUserData())) return false;

  // Wipe per-user LS keys including settings:* (clearLocalProgress spares them).
  wipeUserLocalStorage();

  // Also explicitly remove settings keys in case wipeUserLocalStorage missed
  // them due to an ITP guard.
  try {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(KEY_SETTINGS);
      window.localStorage.removeItem(KEY_SETTINGS_LAST_PUSHED);
    }
  } catch {
    // Best-effort.
  }

  // From here every other page knows the device is no longer theirs and stops
  // saving (deviceOwner.ts). One may have saved after the first clear: clear again.
  const fresh = freshSyncStatus(incomingUserId);
  writeLocalStorage(KEY_SYNC_STATUS, fresh);
  await clearIdbPendingQueue();
  await clearIdbUserData();

  // Restore incoming user's archive (no-op if no archive exists), with its cursors,
  // so pullAndMerge starts from where this user left off on this device.
  await restoreUserData(incomingUserId);
  if (storedOwner() !== incomingUserId) {
    // An archive that names no owner, or another: its cursors cannot be trusted.
    window.localStorage.removeItem(KEY_SYNC_STATUS);
    writeLocalStorage(KEY_SYNC_STATUS, fresh);
  }
  return true;
}
