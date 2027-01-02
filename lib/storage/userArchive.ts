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

import { idbTryDelete, idbTryGet, idbTryPut, idbTryUpdate } from "@/lib/idb/db";
import { storedOwner, switchUnderWay } from "@/lib/sync/deviceOwner";
import {
  extractAheadArchivedCards,
  extractQueueCardsFromCloudRows,
  isArchiveBlob,
  mergeArchiveBlobs,
  mergeArchiveValue,
  mergePendingQueueCards,
  partitionCloudRowsByOwner,
  type ArchiveBlob,
} from "@/lib/storage/archiveMerge";
import { toCloudRows } from "@/lib/sync/cloud";
import {
  loadPendingQueue,
  loadSyncStatus,
  setUnreadIdbQueueOwner,
} from "@/lib/sync/persistence";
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

function parseArchiveBlob(raw: string | null): ArchiveBlob | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isArchiveBlob(parsed)) {
      console.warn("[userArchive] malformed archive blob, ignoring");
      return null;
    }
    return parsed;
  } catch {
    console.warn("[userArchive] malformed archive blob, ignoring");
    return null;
  }
}

function setArchiveRestorePending(pending: boolean, userId?: string): void {
  try {
    const status = loadSyncStatus();
    setUnreadIdbQueueOwner(pending ? (userId ?? status.ownerUserId) : null);
    if (Boolean(status.archiveRestorePending) === pending) return;
    // Write directly without dispatching a synthetic KEY_SYNC_STATUS StorageEvent,
    // because restoreUserData runs while KEY_ACCOUNT_SWITCH is still set and an
    // extra StorageEvent would trigger AuthProvider's stale-tab reload listener.
    const next = { ...status };
    if (pending) next.archiveRestorePending = true;
    else delete next.archiveRestorePending;
    window.localStorage.setItem(KEY_SYNC_STATUS, JSON.stringify(next));
  } catch {
    // Best-effort hint.
  }
}

function isStillOwner(userId: string): boolean {
  return switchUnderWay() === null && storedOwner() === userId;
}

function hasPendingArchiveHint(userId: string): boolean {
  try {
    if (window.localStorage.getItem(userArchiveKey(userId)) !== null) return true;
  } catch {
    // Fall through to status flag.
  }
  return loadSyncStatus().archiveRestorePending === true;
}

/**
 * Checks whether `userId` has an un-restored archive in either localStorage
 * (fast sync path via archive key or `archiveRestorePending`) OR IndexedDB
 * directly (fallback independent of localStorage when quota prevented saving
 * both the queue and the hint, #2479).
 *
 * Fails closed: when IndexedDB cannot be read (`failed`, `corrupt`,
 * `unavailable` with `indexedDB` present, or thrown), archive presence is
 * unknown and treated as pending so live IndexedDB rows stay merge-only until
 * a probe succeeds cleanly.
 */
export async function hasPendingArchive(userId: string): Promise<boolean> {
  if (hasPendingArchiveHint(userId)) return true;
  try {
    const read = await idbTryGet(userArchiveKey(userId));
    if (
      read.status === "failed" ||
      read.status === "corrupt" ||
      (read.status === "unavailable" && typeof indexedDB !== "undefined")
    ) {
      return true;
    }
    if (read.status === "ok" && read.value !== null) return true;
    if (isStillOwner(userId)) setUnreadIdbQueueOwner(null);
    return false;
  } catch {
    return true;
  }
}

type ArchiveReadResult =
  | { status: "found"; blob: ArchiveBlob; raw: string; fromIdb: boolean }
  | { status: "missing" }
  | { status: "read-failed" };

/**
 * Tracks the exact serialised archive snapshot last fully restored by
 * `restoreUserData(userId)` so the following `dropArchive(userId)` can perform
 * an atomic compare-and-delete without changing `restoreUserData`'s boolean
 * return contract (#2479).
 */
const lastConsumedArchive = new Map<string, string>();

async function readArchiveBlob(userId: string): Promise<ArchiveReadResult> {
  const ls = window.localStorage;
  const archiveKey = userArchiveKey(userId);
  const lsRaw = ls.getItem(archiveKey);
  if (lsRaw !== null) {
    const blob = parseArchiveBlob(lsRaw);
    return blob ? { status: "found", blob, raw: lsRaw, fromIdb: false } : { status: "missing" };
  }
  const read = await idbTryGet(archiveKey);
  if (
    read.status === "failed" ||
    read.status === "corrupt" ||
    (read.status === "unavailable" && typeof indexedDB !== "undefined")
  ) {
    return { status: "read-failed" };
  }
  if (read.status !== "ok" || read.value === null) return { status: "missing" };
  const blob = parseArchiveBlob(read.value);
  return blob ? { status: "found", blob, raw: read.value, fromIdb: true } : { status: "missing" };
}

async function idbCasDelete(key: string, expectedRaw: string): Promise<void> {
  await idbTryUpdate<void>(key, (currentIdb) =>
    currentIdb === expectedRaw
      ? { action: "delete", result: undefined }
      : { action: "keep", result: undefined },
  );
}

async function writeArchiveBlob(
  userId: string,
  blob: ArchiveBlob,
  expectedLsRaw: string | null = null,
  expectedIdbRaw: string | null = null,
): Promise<boolean> {
  const ls = window.localStorage;
  const archiveKey = userArchiveKey(userId);
  const json = JSON.stringify(blob);
  try {
    ls.setItem(archiveKey, json);
    if (expectedIdbRaw !== null) await idbCasDelete(archiveKey, expectedIdbRaw);
    return true;
  } catch {
    // Too big for localStorage. Only remove an older archive there if it still
    // matches the exact snapshot we read before the async IDB write (#2479).
    if (!(await idbTryPut(archiveKey, json))) return false;
    if (expectedLsRaw !== null && ls.getItem(archiveKey) === expectedLsRaw) {
      ls.removeItem(archiveKey);
    }
    return true;
  }
}

/**
 * Replaces a partly restored archive with only the keys that still failed,
 * rechecking ownership and the exact consumed snapshot across every await
 * (via atomic `idbTryUpdate` CAS and compare-and-remove on `localStorage`) so
 * a newer archive written concurrently by another tab is never overwritten or
 * deleted (#2479).
 */
async function replacePartialArchive(
  userId: string,
  blob: ArchiveBlob,
  consumedRaw: string,
  fromIdb: boolean,
): Promise<boolean> {
  const ls = window.localStorage;
  const archiveKey = userArchiveKey(userId);
  const json = JSON.stringify(blob);

  if (!fromIdb) {
    if (!isStillOwner(userId) || ls.getItem(archiveKey) !== consumedRaw) return false;
    try {
      ls.setItem(archiveKey, json);
      return true;
    } catch {
      // Too big for localStorage: fall back to an atomic CAS IndexedDB write.
    }
  }

  const expectedIdb = fromIdb ? consumedRaw : null;
  const expectedLs = fromIdb ? null : consumedRaw;
  const idbWrite = await idbTryUpdate<boolean>(archiveKey, (currentIdb) => {
    if (
      !isStillOwner(userId) ||
      currentIdb !== expectedIdb ||
      ls.getItem(archiveKey) !== expectedLs
    ) {
      return { action: "keep", result: false };
    }
    return { action: "put", value: json, result: true };
  });
  if (idbWrite.status !== "ok" || !idbWrite.result) return false;
  if (fromIdb) return true;

  if (isStillOwner(userId) && ls.getItem(archiveKey) === consumedRaw) {
    ls.removeItem(archiveKey);
    return true;
  }

  // Ownership changed or localStorage was concurrently replaced while the IDB
  // fallback write was in flight: roll back our exact IDB copy without touching
  // the newer localStorage archive.
  await idbCasDelete(archiveKey, json);
  return false;
}

/**
 * Snapshot the current user's full local state into a single JSON blob stored
 * under `poke-memory:user-archive:<userId>`, in localStorage or, when it does not
 * fit there, in IndexedDB (#2214). If an un-restored archive already exists for
 * this user (from an earlier partial restore), its keys are merged into the new
 * snapshot so unsent grades are never overwritten (#2479).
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

    // Snapshot IDB keys, always checking IDB for a leftover archive when LS has
    // none (even if quota previously prevented saving archiveRestorePending, #2479).
    const archiveKey = userArchiveKey(userId);
    const existingLsRaw = ls.getItem(archiveKey);
    const [idbValues, existingIdbRead] = await Promise.all([
      Promise.all(IDB_ARCHIVE_KEYS.map(async (key) => ({ key, read: await idbTryGet(key) }))),
      existingLsRaw === null ? idbTryGet(archiveKey) : Promise.resolve(null),
    ]);
    const idbData: Record<string, string> = {};
    const foreignQueues = new Map<string, string>();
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
      if (read.status === "ok" && read.value !== null) {
        if (key === KEY_PENDING_GRADE_QUEUE) {
          const { ownerRaw, foreignByOwner } = partitionCloudRowsByOwner(read.value, userId);
          if (ownerRaw !== null) idbData[key] = ownerRaw;
          for (const [foreignUserId, foreignRaw] of foreignByOwner) {
            foreignQueues.set(foreignUserId, foreignRaw);
          }
        } else {
          idbData[key] = read.value;
        }
      }
    }
    if (
      existingIdbRead !== null &&
      (existingIdbRead.status === "failed" ||
        (existingIdbRead.status === "unavailable" && typeof indexedDB !== "undefined"))
    ) {
      return false;
    }

    // Route any foreign-owner IDB pending-queue rows into each foreign owner's
    // own archive BEFORE clearing the live queue so they are never mixed into
    // `userId`'s archive and are recovered cleanly on that user's switch (#2479).
    for (const [foreignUserId, foreignRaw] of foreignQueues) {
      const existingForeign = await readArchiveBlob(foreignUserId);
      if (existingForeign.status === "read-failed") return false;
      const foreignPatch: ArchiveBlob = {
        v: 1,
        ls: {},
        idb: { [KEY_PENDING_GRADE_QUEUE]: foreignRaw },
      };
      const mergedForeign =
        existingForeign.status === "found"
          ? mergeArchiveBlobs(existingForeign.blob, foreignPatch)
          : foreignPatch;
      const savedForeign =
        existingForeign.status === "found" && existingForeign.fromIdb
          ? await idbTryPut(userArchiveKey(foreignUserId), JSON.stringify(mergedForeign))
          : await writeArchiveBlob(
              foreignUserId,
              mergedForeign,
              existingForeign.status === "found" ? existingForeign.raw : null,
              null,
            );
      if (!savedForeign) return false;
    }

    const currentBlob: ArchiveBlob = { v: 1, ls: lsData, idb: idbData };
    // Preserve any un-restored keys left behind by an earlier partial restore (#2479).
    const existingRaw =
      existingLsRaw ?? (existingIdbRead?.status === "ok" ? existingIdbRead.value : null);
    const existingBlob = parseArchiveBlob(existingRaw);
    const fromIdb = existingLsRaw === null && existingBlob !== null;
    const blob = existingBlob ? mergeArchiveBlobs(existingBlob, currentBlob) : currentBlob;
    return await writeArchiveBlob(userId, blob, existingLsRaw, fromIdb ? existingRaw : null);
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
type ReconcilePendingQueueResult = {
  lsFailedRaw: string | null;
  idbFailedRaw: string | null;
  ownerLost: boolean;
  anyWritten: boolean;
};

/**
 * Atomically reconciles all owner pending-grade queue entries across live
 * IndexedDB, live localStorage, any archived IndexedDB queue blob, and any
 * extra ahead cards into BOTH IndexedDB and localStorage before an archive is
 * dropped (#2479).
 */
async function reconcilePendingQueueAcrossStores(
  userId: string,
  ls: Storage,
  extraCards: ReturnType<typeof extractAheadArchivedCards>,
  archivedIdbQueueRaw: string | null,
  checkOwner: boolean,
): Promise<ReconcilePendingQueueResult> {
  const archivedIdbCards =
    archivedIdbQueueRaw === null
      ? []
      : extractQueueCardsFromCloudRows(archivedIdbQueueRaw, userId);
  let observedLiveIdbCards: ReturnType<typeof extractAheadArchivedCards> = [];
  let ownerLost = false;

  const idbUpdate = await idbTryUpdate<ReturnType<typeof extractAheadArchivedCards>>(
    KEY_PENDING_GRADE_QUEUE,
    (currentIdb) => {
      if (checkOwner && !isStillOwner(userId)) {
        ownerLost = true;
        return { action: "abort", result: [] };
      }
      const liveIdbCards =
        currentIdb === null ? [] : extractQueueCardsFromCloudRows(currentIdb, userId);
      observedLiveIdbCards = mergePendingQueueCards(observedLiveIdbCards, liveIdbCards);
      const allCards = mergePendingQueueCards(
        extraCards,
        mergePendingQueueCards(archivedIdbCards, mergePendingQueueCards(liveIdbCards, loadPendingQueue())),
      );
      if (allCards.length === 0 && archivedIdbQueueRaw === null) {
        return { action: "keep", result: [] };
      }
      const baseIdb =
        archivedIdbQueueRaw !== null
          ? mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "idb", archivedIdbQueueRaw, currentIdb)
          : currentIdb;
      const nextIdb =
        allCards.length > 0
          ? mergeArchiveValue(
              KEY_PENDING_GRADE_QUEUE,
              "idb",
              JSON.stringify(toCloudRows(allCards).map((row) => ({ ...row, user_id: userId }))),
              baseIdb,
            )
          : baseIdb!;
      return { action: "put", value: nextIdb, result: allCards };
    },
  );

  if (ownerLost || idbUpdate.status === "aborted" || (checkOwner && !isStillOwner(userId))) {
    return { lsFailedRaw: null, idbFailedRaw: null, ownerLost: true, anyWritten: false };
  }

  let anyWritten = idbUpdate.status === "ok" && (idbUpdate.result.length > 0 || archivedIdbQueueRaw !== null);
  const cardsForLs =
    idbUpdate.status === "ok"
      ? mergePendingQueueCards(idbUpdate.result, loadPendingQueue())
      : mergePendingQueueCards(
          extraCards,
          mergePendingQueueCards(
            archivedIdbCards,
            mergePendingQueueCards(observedLiveIdbCards, loadPendingQueue()),
          ),
        );

  let lsFailedRaw: string | null = null;
  if (cardsForLs.length > 0) {
    const mergedJson = JSON.stringify(cardsForLs);
    try {
      ls.setItem(KEY_PENDING_GRADE_QUEUE, mergedJson);
      anyWritten = true;
    } catch {
      lsFailedRaw = mergedJson;
    }
  }

  let idbFailedRaw: string | null = null;
  const idbUnavailableWhenRequired =
    idbUpdate.status === "unavailable" &&
    (typeof indexedDB !== "undefined" || archivedIdbQueueRaw !== null);
  if (idbUpdate.status === "failed" || idbUnavailableWhenRequired) {
    const rowsJson =
      cardsForLs.length > 0
        ? JSON.stringify(toCloudRows(cardsForLs).map((row) => ({ ...row, user_id: userId })))
        : null;
    if (rowsJson !== null && archivedIdbQueueRaw !== null) {
      idbFailedRaw = mergeArchiveValue(
        KEY_PENDING_GRADE_QUEUE,
        "idb",
        rowsJson,
        archivedIdbQueueRaw,
      );
    } else {
      idbFailedRaw = rowsJson ?? archivedIdbQueueRaw;
    }
  }

  return { lsFailedRaw, idbFailedRaw, ownerLost: false, anyWritten };
}

export async function restoreUserData(userId: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  lastConsumedArchive.delete(userId);

  try {
    const ls = window.localStorage;
    const found = await readArchiveBlob(userId);
    if (found.status === "read-failed") {
      setArchiveRestorePending(true, userId);
      return false;
    }
    if (found.status !== "found") return false;
    const { blob, raw } = found;

    let complete = true;
    const toLocalStorage = (key: string, val: string): boolean => {
      try {
        ls.setItem(key, val);
        return true;
      } catch {
        // Quota - skip this key but keep restoring others.
        complete = false;
        return false;
      }
    };
    for (const [key, val] of Object.entries(blob.ls)) {
      toLocalStorage(key, val);
    }

    await Promise.all(
      Object.entries(blob.idb).map(async ([key, val]) => {
        // Pending queue is reconciled atomically across both stores below.
        if (key === KEY_PENDING_GRADE_QUEUE) return;
        if (await idbTryPut(key, val)) return;
        toLocalStorage(key, val);
      }),
    );

    const archivedIdbQueueRaw = blob.idb[KEY_PENDING_GRADE_QUEUE] ?? null;
    if (archivedIdbQueueRaw !== null || loadPendingQueue().length > 0) {
      const reconciled = await reconcilePendingQueueAcrossStores(
        userId,
        ls,
        [],
        archivedIdbQueueRaw,
        false,
      );
      if (reconciled.lsFailedRaw !== null || reconciled.idbFailedRaw !== null) {
        complete = false;
      }
    }

    if (!complete) {
      setArchiveRestorePending(true, userId);
    } else {
      lastConsumedArchive.set(userId, raw);
    }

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

/**
 * Retries restoring any archive left behind when an earlier restore for
 * `userId` hit quota or failed to write a key (#2479).
 *
 * Safe on a live device already owned by `userId`: every key is merged via
 * `mergeArchiveValue` so newer grades, settings, or sync cursors are never
 * overwritten, and any archived reviewed cards ahead of the device's session
 * are also merged into `KEY_PENDING_GRADE_QUEUE` so they reach the cloud.
 *
 * Drops the archive once every remaining key succeeds; otherwise shrinks it
 * (best-effort) to only the keys that still failed so the next load retries.
 */
export async function retryPendingArchiveRestore(userId: string): Promise<boolean> {
  if (typeof window === "undefined") return true;
  if (!isStillOwner(userId)) return false;

  try {
    const ls = window.localStorage;
    const found = await readArchiveBlob(userId);
    if (found.status === "read-failed") {
      if (isStillOwner(userId)) setArchiveRestorePending(true, userId);
      return false;
    }
    if (!isStillOwner(userId)) return false;
    if (found.status === "missing") {
      setArchiveRestorePending(false);
      return true;
    }
    const { blob, raw, fromIdb } = found;

    const failedLs: Record<string, string> = {};
    const failedIdb: Record<string, string> = {};
    const aheadCards: ReturnType<typeof extractAheadArchivedCards> = [];
    let anyWritten = false;
    let ownerLost = false;

    for (const [key, archivedVal] of Object.entries(blob.ls)) {
      if (!isStillOwner(userId)) return false;
      const currentVal = ls.getItem(key);
      if (key === KEY_REVIEW_SESSION) {
        aheadCards.push(...extractAheadArchivedCards(archivedVal, currentVal));
      }
      const merged = mergeArchiveValue(key, "ls", archivedVal, currentVal);
      try {
        ls.setItem(key, merged);
        anyWritten = true;
      } catch {
        failedLs[key] = archivedVal;
      }
    }

    await Promise.all(
      Object.entries(blob.idb).map(async ([key, archivedVal]) => {
        // Pending queue is reconciled atomically across both stores below.
        if (key === KEY_PENDING_GRADE_QUEUE) return;
        if (!isStillOwner(userId)) {
          ownerLost = true;
          return;
        }
        let localAhead: ReturnType<typeof extractAheadArchivedCards> = [];
        const updated = await idbTryUpdate<void>(key, (currentIdb) => {
          if (!isStillOwner(userId)) {
            ownerLost = true;
            return { action: "abort", result: undefined };
          }
          const currentVal =
            currentIdb ?? (key === KEY_REVIEW_SESSION ? ls.getItem(key) : null);
          localAhead =
            key === KEY_REVIEW_SESSION
              ? extractAheadArchivedCards(archivedVal, currentVal)
              : [];
          const merged = mergeArchiveValue(key, "idb", archivedVal, currentVal);
          return { action: "put", value: merged, result: undefined };
        });

        if (updated.status === "ok") {
          aheadCards.push(...localAhead);
          anyWritten = true;
          return;
        }
        if (updated.status === "aborted") {
          ownerLost = true;
          return;
        }
        // Fail closed when IDB is supported but unreadable/unwritable so newer
        // grades are never overwritten by a stale archive or LS fallback (#2479).
        if (updated.status === "failed" || typeof indexedDB !== "undefined") {
          failedIdb[key] = archivedVal;
          return;
        }
        if (!isStillOwner(userId)) {
          ownerLost = true;
          return;
        }
        const currentVal = key === KEY_REVIEW_SESSION ? ls.getItem(key) : null;
        const merged = mergeArchiveValue(key, "idb", archivedVal, currentVal);
        try {
          ls.setItem(key, merged);
          if (key === KEY_REVIEW_SESSION) {
            aheadCards.push(...extractAheadArchivedCards(archivedVal, currentVal));
          }
          anyWritten = true;
        } catch {
          failedIdb[key] = archivedVal;
        }
      }),
    );

    if (ownerLost || !isStillOwner(userId)) return false;

    const archivedIdbQueueRaw = blob.idb[KEY_PENDING_GRADE_QUEUE] ?? null;
    if (
      aheadCards.length > 0 ||
      archivedIdbQueueRaw !== null ||
      blob.ls[KEY_PENDING_GRADE_QUEUE] !== undefined
    ) {
      const reconciled = await reconcilePendingQueueAcrossStores(
        userId,
        ls,
        aheadCards,
        archivedIdbQueueRaw,
        true,
      );
      if (reconciled.ownerLost) {
        ownerLost = true;
      } else {
        if (reconciled.anyWritten) anyWritten = true;
        if (reconciled.lsFailedRaw !== null) {
          failedLs[KEY_PENDING_GRADE_QUEUE] = mergeArchiveValue(
            KEY_PENDING_GRADE_QUEUE,
            "ls",
            reconciled.lsFailedRaw,
            failedLs[KEY_PENDING_GRADE_QUEUE] ?? null,
          );
        }
        if (reconciled.idbFailedRaw !== null) {
          failedIdb[KEY_PENDING_GRADE_QUEUE] = mergeArchiveValue(
            KEY_PENDING_GRADE_QUEUE,
            "idb",
            reconciled.idbFailedRaw,
            failedIdb[KEY_PENDING_GRADE_QUEUE] ?? null,
          );
        }
      }
    }

    if (ownerLost || !isStillOwner(userId)) return false;

    if (anyWritten) {
      try {
        window.dispatchEvent(new StorageEvent("storage", { key: KEY_REVIEW_SESSION }));
        window.dispatchEvent(new StorageEvent("storage", { key: KEY_GRADE_LOG }));
      } catch {
        // Older browsers / non-standard envs.
      }
    }

    if (Object.keys(failedLs).length === 0 && Object.keys(failedIdb).length === 0) {
      await dropArchive(userId, raw);
      if (isStillOwner(userId)) setArchiveRestorePending(false);
      return true;
    }

    // Best-effort shrink to only the keys that still failed.
    setArchiveRestorePending(true, userId);
    await replacePartialArchive(userId, { v: 1, ls: failedLs, idb: failedIdb }, raw, fromIdb);
    return false;
  } catch (e) {
    if (isStillOwner(userId)) setArchiveRestorePending(true, userId);
    console.warn("[userArchive] retryPendingArchiveRestore failed (non-fatal):", e);
    return false;
  }
}

/**
 * Removes a user's archive once it is back on the device, wherever it was kept.
 * Uses an atomic single-transaction compare-and-delete in IndexedDB (and
 * compare-and-remove in `localStorage`) verifying ownership and exact content
 * match against the consumed archive so a newer archive written concurrently
 * by another tab is never deleted (#2479).
 */
export async function dropArchive(userId: string, expectedRaw?: string): Promise<void> {
  const archiveKey = userArchiveKey(userId);
  const consumedRaw = expectedRaw ?? lastConsumedArchive.get(userId) ?? null;
  lastConsumedArchive.delete(userId);

  if (consumedRaw !== null && !isStillOwner(userId)) return;

  try {
    const currentLs = window.localStorage.getItem(archiveKey);
    if (currentLs !== null && (consumedRaw === null || currentLs === consumedRaw)) {
      window.localStorage.removeItem(archiveKey);
    }
  } catch {
    // localStorage inaccessible: nothing was kept there.
  }

  if (consumedRaw === null) {
    await idbTryDelete([archiveKey]);
    return;
  }

  await idbTryUpdate<void>(archiveKey, (currentIdb) => {
    if (!isStillOwner(userId) || currentIdb !== consumedRaw) {
      return { action: "keep", result: undefined };
    }
    return { action: "delete", result: undefined };
  });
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
