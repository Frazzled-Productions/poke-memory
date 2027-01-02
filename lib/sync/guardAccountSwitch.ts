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
  mirrorActiveOwnerToIdb,
  saveSyncStatus,
  setUnreadIdbQueueOwner,
  type SyncStatus,
} from "@/lib/sync/persistence";
import {
  archiveUserData,
  dropArchive,
  hasPendingArchive,
  restoreUserData,
  retryPendingArchiveRestore,
  clearIdbPendingQueue,
  clearIdbUserData,
} from "@/lib/storage/userArchive";
import {
  KEY_SETTINGS,
  KEY_SETTINGS_LAST_PUSHED,
  KEY_ACCOUNT_SWITCH,
  KEY_SYNC_STATUS,
} from "@/lib/storage/keys";
import { stopRemindersHere } from "@/lib/push/subscribe";
import { storedOwner, switchUnderWay, type SwitchUnderWay } from "@/lib/sync/deviceOwner";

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
      //   qa-seed-active, user-archive:*, account-switch:v1.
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
        !k.startsWith("poke-memory:user-archive") &&
        k !== KEY_ACCOUNT_SWITCH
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

function mark(state: SwitchUnderWay | null): void {
  const ls = window.localStorage;
  if (state === null) ls.removeItem(KEY_ACCOUNT_SWITCH);
  else ls.setItem(KEY_ACCOUNT_SWITCH, JSON.stringify(state));
}

function isOwnerReady(userId: string): boolean {
  return switchUnderWay() === null && storedOwner() === userId;
}

/**
 * Returns true once local storage is in the correct state for `incomingUserId`
 * to merge from cloud. Returns false, with nothing cleared from localStorage and
 * the owner unchanged, when the outgoing user's data could not be archived or
 * their cards could not be deleted: the incoming user must not be signed in on top
 * of them, and grades not yet pushed exist nowhere else.
 */
export async function guardAccountSwitch(incomingUserId: string): Promise<boolean> {
  // Already theirs: skip locking when nothing is pending, but recheck
  // ownership and switch state AFTER each async step completes so another tab
  // switching the device mid-await cannot publish a stale session (#2479).
  if (isOwnerReady(incomingUserId)) {
    let pending = true;
    try {
      pending = await hasPendingArchive(incomingUserId);
    } catch {
      // Unknown archive presence: keep IndexedDB pending queue merge-only
      // until an archive probe succeeds cleanly (#2479).
      setUnreadIdbQueueOwner(incomingUserId);
      pending = true;
    }
    if (isOwnerReady(incomingUserId)) {
      if (!pending) {
        await mirrorActiveOwnerToIdb(incomingUserId);
        return isOwnerReady(incomingUserId);
      }
      return guarded(async () => {
        if (!isOwnerReady(incomingUserId)) {
          return switchTo(incomingUserId);
        }
        await retryPendingArchiveRestore(incomingUserId);
        if (!isOwnerReady(incomingUserId)) return false;
        await mirrorActiveOwnerToIdb(incomingUserId);
        return isOwnerReady(incomingUserId);
      });
    }
  }
  return guarded(() => switchTo(incomingUserId));
}

/**
 * Finishes a switch that was cut off, when nobody is signed in to do it. Returns
 * whether the device is whole.
 */
export async function finishAccountSwitch(): Promise<boolean> {
  return guarded(async () => {
    const cut = switchUnderWay();
    if (cut?.archived) return switchTo(cut.to);
    // Nothing had been cleared yet: the device is still the previous account's.
    mark(null);
    return true;
  });
}

async function guarded(task: () => Promise<boolean>): Promise<boolean> {
  try {
    return await whenNoSwitch(task);
  } catch (e) {
    console.warn("[guardAccountSwitch] the switch failed:", e);
    return false;
  }
}

async function switchTo(incomingUserId: string): Promise<boolean> {
  const resuming = switchUnderWay()?.archived === true;

  if (!resuming) {
    const ownerUserId = storedOwner();
    // Guest path: no archive/clear needed. Recorded now, not when the first pull ends:
    // if that fails, the next account must not take this one's cards for a guest's.
    // Still clear any orphaned IDB pending-grade queue first (#2373): a guest
    // never writes one, so any entry there was left behind by an account that
    // wiped on a pre-#2366 build and would otherwise be replayed under the new
    // session. Refuse sign-in if the queue cannot be cleared.
    if (ownerUserId === null || ownerUserId === incomingUserId) {
      if (ownerUserId === null && !(await clearIdbPendingQueue())) return false;
      mark(null);
      if (ownerUserId === null) {
        saveSyncStatus({ ...loadSyncStatus(), ownerUserId: incomingUserId, claimPending: true });
      }
      await mirrorActiveOwnerToIdb(incomingUserId);
      return isOwnerReady(incomingUserId);
    }

    // Different user: archive → clear → fresh SyncStatus → restore. From here on no
    // other page saves (deviceOwner.ts), so nothing lands after the archive is made.
    mark({ to: incomingUserId, archived: false });
    if (!(await archiveUserData(ownerUserId).catch(() => false))) {
      mark(null);
      return false;
    }
  }
  mark({ to: incomingUserId, archived: true });

  // Delete the pending-grade queue's IndexedDB copy (the service worker reads it),
  // and the IDB-primary review session and grade log. Without this the
  // incoming user inherits the outgoing user's session (loadSession is
  // IDB-first; the LS wipe below cannot reach IDB), and callback-complete
  // pushes it into their cloud account on an empty-cloud first sign-in -
  // the #1712 cross-account blending class. Runs after archiveUserData (the
  // snapshot is already taken) and before restoreUserData (so a restored
  // archive is not wiped). (#1850)
  if (!(await clearIdbPendingQueue()) || !(await clearIdbUserData())) {
    // The first time, everything but the queue's copy is still in place. After a cut
    // it may not be, so leave the mark: nothing is saved until a load finishes this.
    if (!resuming) mark(null);
    return false;
  }

  // The outgoing account's session may be long gone, so only this browser's half.
  await stopRemindersHere();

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

  // Restore incoming user's archive (no-op if no archive exists), with its cursors,
  // so pullAndMerge starts from where this user left off on this device.
  setUnreadIdbQueueOwner(null);
  const fresh = JSON.stringify(freshSyncStatus(incomingUserId));
  window.localStorage.setItem(KEY_SYNC_STATUS, fresh);
  const restored = await restoreUserData(incomingUserId);
  // An archive that names no owner, or another: its cursors cannot be trusted.
  if (storedOwner() !== incomingUserId) {
    const pending = loadSyncStatus().archiveRestorePending === true;
    window.localStorage.setItem(
      KEY_SYNC_STATUS,
      JSON.stringify(
        pending
          ? { ...freshSyncStatus(incomingUserId), archiveRestorePending: true }
          : freshSyncStatus(incomingUserId),
      ),
    );
  }

  // Done. Only now may the archive go: a load that resumed would need it again.
  mark(null);
  await mirrorActiveOwnerToIdb(incomingUserId);
  if (!isOwnerReady(incomingUserId)) return false;
  if (restored) await dropArchive(incomingUserId);
  return isOwnerReady(incomingUserId);
}
