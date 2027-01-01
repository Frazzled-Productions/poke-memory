import { openDB, type IDBPDatabase } from "idb";
import { isKnownCardType } from "@/lib/review/card-shape";
import { isFsrsInvalidState, type ReviewState } from "@/lib/srs/scheduler";
import { KEY_REVIEW_SESSION, KEY_GRADE_LOG, KEY_PENDING_GRADE_QUEUE } from "@/lib/storage/keys";
import { pageIsStale, storedOwner, switchUnderWay } from "@/lib/sync/deviceOwner";

// Module-level availability flag. Set to false on the first open() failure
// so subsequent calls fall back to localStorage gracefully.
let idbAvailable = true;
// Keys whose own read or write failed since the page loaded. Only that key falls
// back to localStorage: a broken grade log must not hide the review session.
const offKeys = new Set<string>();
let dbPromise: Promise<IDBPDatabase> | null = null;

export const DB_NAME = "poke-memory";
/**
 * Current schema version.
 *
 * v1: `kv` store (review-session, grade-log, pending-grade-queue, …).
 * v2: adds `offline-pack` store (sprite/cry blobs for offline practice).
 *
 * This constant is the single source of truth. `lib/pwa/offlineStore.ts` and
 * `app/sw.ts` must both open the DB at this version with an upgrade handler
 * that creates BOTH stores idempotently so whichever context triggers the
 * upgrade first yields a consistent schema.
 */
export const DB_VERSION = 2;
export const STORE_KV = "kv";
export const STORE_OFFLINE_PACK = "offline-pack";

// Keep the internal alias for existing code in this file.
const STORE_NAME = STORE_KV;

/** Opens the poke-memory database at version 2 with `kv` and `offline-pack` stores. */
export function openAppDb(): Promise<IDBPDatabase> {
  if (typeof window === "undefined") {
    // Server-side: return a promise that never resolves to keep the caller
    // waiting, but never executed because all callers guard on idbAvailable.
    return new Promise(() => {});
  }
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        // Observe the upgrade transaction's done promise before anything can
        // abort it so an exception in upgrade never leaks an unhandled
        // AbortError rejection (#2496).
        transaction.done.catch(() => {});
        // Create kv store on fresh install or upgrade from before v1.
        if (oldVersion < 1) {
          if (!db.objectStoreNames.contains(STORE_KV)) {
            db.createObjectStore(STORE_KV);
          }
        }
        // Create offline-pack store when upgrading from v1 to v2, or on
        // fresh install (oldVersion === 0 falls through both guards).
        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains(STORE_OFFLINE_PACK)) {
            db.createObjectStore(STORE_OFFLINE_PACK);
          }
        }
      },
      blocking(_currentVersion, _blockedVersion, event) {
        // This connection is blocking a newer-version upgrade request from
        // another context (e.g. a SW or another tab that upgraded to v2).
        // Close immediately so the upgrade can proceed.
        // event.target is the IDBDatabase that is blocking (per the IDB spec's
        // versionchange event: it fires on the open connection, not the request).
        const db = event.target as IDBDatabase | null;
        if (db) db.close();
        dbPromise = null;
      },
      blocked() {
        // A v1 connection elsewhere is blocking our v2 upgrade. Log and
        // continue - the upgrade will complete once the old connection closes.
        console.warn("[poke-memory] IDB upgrade blocked by another context; waiting for it to close.");
      },
    }).catch((err) => {
      console.warn("[poke-memory] IndexedDB unavailable, falling back to localStorage:", err);
      idbAvailable = false;
      dbPromise = null;
      return Promise.reject(err);
    });
  }
  return dbPromise;
}

/**
 * Returns true when IndexedDB opened and nothing has failed since the page loaded:
 * for `key`, or for any key when none is given.
 */
export function isIdbAvailable(key?: string): boolean {
  return idbAvailable && (key === undefined ? offKeys.size === 0 : !offKeys.has(key));
}

/**
 * Reads one key from the kv store inside an explicit readonly transaction
 * whose `tx.done` promise is observed immediately and awaited before returning.
 * `idb`'s shorthand `db.get()` creates a readonly transaction without awaiting
 * `tx.done`, so an aborted read leaks an unhandled `AbortError` rejection
 * (#2498), and returning before `tx.done` settles would hide a late abort
 * (#2500).
 */
async function idbReadKey(db: IDBPDatabase, key: string): Promise<unknown> {
  const tx = db.transaction(STORE_NAME, "readonly");
  const done = tx.done;
  done.catch(() => {});
  const value = await tx.store.get(key);
  await done;
  return value;
}

async function idbReadKeyWithPresence(
  db: IDBPDatabase,
  key: string,
): Promise<{ value: unknown; exists: boolean }> {
  const tx = db.transaction(STORE_NAME, "readonly");
  const done = tx.done;
  done.catch(() => {});
  const [value, count] = await Promise.all([tx.store.get(key), tx.store.count(key)]);
  await done;
  return { value, exists: count > 0 };
}

/**
 * Atomically reads and optionally updates one key in the kv store inside a
 * single `readwrite` transaction whose `tx.done` promise is observed before
 * any request can abort it (#2498).
 *
 * `compute(raw)` runs synchronously inside the transaction and returns:
 *   - `{ action: "put", value, result }` to write `value` and commit;
 *   - `{ action: "keep", result }` to commit without writing;
 *   - `{ action: "abort", result }` to abort the transaction cleanly.
 */
function abortTxQuietly(tx: { abort: () => void }): void {
  try {
    tx.abort();
  } catch {
    // Transaction may already be finished.
  }
}

type IdbUpdateOutcome<T> =
  | { action: "put"; value: string; result: T }
  | { action: "keep"; result: T }
  | { action: "abort"; result: T };

type IdbUpdateCompute<T> = (raw: unknown, exists: boolean) => IdbUpdateOutcome<T>;

export async function idbUpdateKey<T>(
  db: IDBPDatabase,
  key: string,
  compute: IdbUpdateCompute<T>,
): Promise<T> {
  const tx = db.transaction(STORE_NAME, "readwrite");
  const done = tx.done;
  done.catch(() => {});
  const [raw, count] = await Promise.all([tx.store.get(key), tx.store.count(key)]);
  let outcome: IdbUpdateOutcome<T>;
  try {
    outcome = compute(raw, count > 0);
  } catch (err) {
    abortTxQuietly(tx);
    throw err;
  }
  if (outcome.action === "abort") {
    abortTxQuietly(tx);
    return outcome.result;
  }
  if (outcome.action === "put") {
    await tx.store.put(outcome.value, key);
  }
  await done;
  return outcome.result;
}

/**
 * Opens the app DB and runs `idbUpdateKey` without disabling `idbAvailable`
 * if `openAppDb()` rejects transiently (e.g. during an atomic sync merge on an
 * IndexedDB-capable browser, where flipping `idbAvailable = false` would hide
 * existing IDB progress on subsequent reads and merges).
 */
export async function idbTryUpdateKey<T>(
  key: string,
  compute: IdbUpdateCompute<T>,
): Promise<T> {
  const wasAvailable = idbAvailable;
  let db: IDBPDatabase;
  try {
    db = await openAppDb();
  } catch (err) {
    idbAvailable = wasAvailable;
    throw err;
  }
  return idbUpdateKey(db, key, compute);
}

/** Gets a value from the kv store. Returns null when unavailable or missing. */
export async function idbGet(key: string): Promise<string | null> {
  if (typeof window === "undefined" || !isIdbAvailable(key)) return null;
  try {
    const db = await openAppDb();
    const val: unknown = await idbReadKey(db, key);
    return typeof val === "string" ? val : null;
  } catch (err) {
    console.warn("[poke-memory] idbGet failed:", err);
    offKeys.add(key);
    return null;
  }
}

/**
 * Gets a value from the kv store and says how it went, for a caller that must not
 * mistake a failed read or a corrupt non-string entry for a missing value. Unlike
 * `idbGet`, it tries even when an earlier failure turned IndexedDB off, tries
 * twice, and turns nothing off.
 *
 * "unavailable" means the database could not be opened twice running, which is
 * how a browser with no IndexedDB answers. "corrupt" means the key is present
 * (`count > 0`) but its stored value is not a string (including stored `undefined`).
 */
export async function idbTryGet(
  key: string,
): Promise<
  | { status: "ok"; value: string | null }
  | { status: "corrupt" | "failed" | "unavailable" }
> {
  let db: IDBPDatabase;
  const wasAvailable = idbAvailable;
  const open = async () => openAppDb();
  try {
    db = await open().catch(open);
  } catch {
    return { status: "unavailable" };
  }
  idbAvailable = wasAvailable;
  const read = async () => idbReadKeyWithPresence(db, key);
  try {
    const { value, exists } = await read().catch(read);
    if (!exists) return { status: "ok", value: null };
    if (typeof value !== "string") return { status: "corrupt" };
    return { status: "ok", value };
  } catch (err) {
    console.warn("[poke-memory] idbTryGet failed:", err);
    return { status: "failed" };
  }
}

/**
 * Turns IndexedDB back on for `key` after a failure, as a page load would. Only for a page
 * where nothing on screen was built from the failed read: Practice, for one,
 * would save its stand-in session over the real one.
 */
export function idbReconnect(key: string): void {
  idbAvailable = true;
  offKeys.delete(key);
}

/** Uses localStorage for `key` until the page reloads. Its record is left alone. */
export function idbTurnOff(key: string): void {
  offKeys.add(key);
}

/**
 * Puts a string value into the kv store. No-ops on failure, and in a page whose
 * device has passed to another account (deviceOwner.ts).
 */
export async function idbSet(key: string, value: string): Promise<void> {
  if (typeof window === "undefined" || !isIdbAvailable(key) || pageIsStale()) return;
  try {
    const db = await openAppDb();
    await db.put(STORE_NAME, value, key);
  } catch (err) {
    console.warn("[poke-memory] idbSet failed:", err);
    offKeys.add(key);
  }
}

/**
 * Puts a string value into the kv store and says how it went, for a caller that
 * would rather fail than fall back to localStorage. Unlike `idbSet`:
 *   - a failure leaves IndexedDB on or off as it was, so one refused write does
 *     not hide everything already stored from the open page (#2236);
 *   - it tries even when an earlier failure turned IndexedDB off, because the
 *     next page load will read IndexedDB again. Success turns it back on.
 *
 * "unavailable" means the database was already off and still cannot be opened.
 */
export async function idbTrySet(
  key: string,
  value: string,
): Promise<"ok" | "failed" | "unavailable"> {
  const wasAvailable = isIdbAvailable(key);
  const wasOpen = idbAvailable;
  let opened = false;
  try {
    const db = await openAppDb();
    opened = true;
    await db.put(STORE_NAME, value, key);
    idbReconnect(key);
    return "ok";
  } catch (err) {
    console.warn("[poke-memory] idbTrySet failed:", err);
    idbAvailable = wasOpen;
    return wasAvailable || opened ? "failed" : "unavailable";
  }
}

/**
 * Puts a string value into the kv store and returns whether it is there. For the
 * account switch: it tries twice, even when an earlier failure turned IndexedDB
 * off, and turns nothing off.
 */
export async function idbTryPut(key: string, value: string): Promise<boolean> {
  const wasAvailable = idbAvailable;
  const put = async () => (await openAppDb()).put(STORE_NAME, value, key);
  try {
    await put().catch(put);
    return true;
  } catch (err) {
    console.warn("[poke-memory] idbTryPut failed:", err);
    return false;
  } finally {
    idbAvailable = wasAvailable;
  }
}

type IdbTryUpdateResult<T> =
  | { status: "ok"; result: T }
  | { status: "aborted"; result: T }
  | { status: "failed" | "unavailable" };

/**
 * Atomically reads, transforms, and writes one key in the kv store inside a
 * single `readwrite` transaction, trying twice like `idbTryGet`/`idbTryPut`
 * even when an earlier failure turned IndexedDB off, and leaving `idbAvailable`
 * unchanged. Fails closed on open/read/commit errors so a failed read is never
 * mistaken for an absent record (#2479).
 */
export async function idbTryUpdate<T>(
  key: string,
  compute: (
    current: string | null,
  ) =>
    | { action: "put"; value: string; result: T }
    | { action: "delete"; result: T }
    | { action: "keep"; result: T }
    | { action: "abort"; result: T },
): Promise<IdbTryUpdateResult<T>> {
  const wasAvailable = idbAvailable;
  let db: IDBPDatabase;
  const open = async () => openAppDb();
  try {
    db = await open().catch(open);
  } catch {
    idbAvailable = wasAvailable;
    return { status: "unavailable" };
  }
  idbAvailable = wasAvailable;

  const attempt = async (): Promise<
    { status: "ok"; result: T } | { status: "aborted"; result: T }
  > => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const done = tx.done;
    done.catch(() => {});
    const raw: unknown = await tx.store.get(key);
    const current = typeof raw === "string" ? raw : null;
    const outcome = compute(current);
    if (outcome.action === "abort") {
      try {
        tx.abort();
      } catch {
        // Transaction may already be finished.
      }
      return { status: "aborted", result: outcome.result };
    }
    if (outcome.action === "put") {
      await tx.store.put(outcome.value, key);
    } else if (outcome.action === "delete") {
      await tx.store.delete(key);
    }
    await done;
    return { status: "ok", result: outcome.result };
  };

  try {
    return await attempt().catch(attempt);
  } catch (err) {
    console.warn("[poke-memory] idbTryUpdate failed:", err);
    return { status: "failed" };
  }
}

/** Deletes a key from the kv store. No-ops on failure, and in a stale page as `idbSet`. */
export async function idbDelete(key: string): Promise<void> {
  if (typeof window === "undefined" || !isIdbAvailable(key) || pageIsStale()) return;
  try {
    const db = await openAppDb();
    await db.delete(STORE_NAME, key);
  } catch (err) {
    console.warn("[poke-memory] idbDelete failed:", err);
    offKeys.add(key);
  }
}

/**
 * Deletes keys from the kv store, all or none, and returns whether they are gone.
 * Unlike `idbDelete`, it tries even when an earlier failure turned IndexedDB off,
 * and tries twice: it clears one account's data before another's session starts.
 * False when the database cannot be opened, unless the browser has no IndexedDB:
 * the data may still be there.
 */
export async function idbTryDelete(keys: readonly (string | IDBKeyRange)[]): Promise<boolean> {
  const wasAvailable = idbAvailable;
  let db: IDBPDatabase;
  const open = async () => openAppDb();
  try {
    db = await open().catch(open);
  } catch {
    return typeof indexedDB === "undefined";
  }
  idbAvailable = wasAvailable;
  const remove = async () => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    // Watch the end of the transaction before anything can fail it.
    const done = tx.done;
    done.catch(() => {});
    try {
      await Promise.all(keys.map(async (key) => tx.store.delete(key)));
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // The failed request has already ended it.
      }
      throw err;
    }
    await done;
  };
  try {
    await remove().catch(remove);
    for (const key of keys) if (typeof key === "string") offKeys.delete(key);
    return true;
  } catch (err) {
    console.warn("[poke-memory] idbTryDelete failed:", err);
    return false;
  }
}

/**
 * Closes the open DB connection and resets the module-level state.
 * Only call from tests - not for production use.
 */
export async function __resetForTests(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // ignore
    }
    dbPromise = null;
  }
  idbAvailable = true;
  offKeys.clear();
}

export const MIGRATION_FLAG_KEY = "migration_done_v1";
const SESSION_LS_KEY = KEY_REVIEW_SESSION;
const GRADE_LOG_LS_KEY = KEY_GRADE_LOG;

/**
 * One-time migration from localStorage to IndexedDB. Idempotent: checks
 * `migration_done_v1` in IndexedDB before copying. If already set, returns
 * immediately.
 *
 * Handles two-tab races by setting the flag and moving data in a single
 * IndexedDB transaction so a second tab opening concurrently will find the
 * flag already set and bail.
 */
export async function migrateFromLocalStorage(): Promise<void> {
  if (typeof window === "undefined" || !idbAvailable) return;

  try {
    const db = await openAppDb();

    // Check the flag first with a separate read so we can bail cheaply.
    const alreadyDone: unknown = await idbReadKey(db, MIGRATION_FLAG_KEY);
    if (alreadyDone === true) return;

    // Read both values from localStorage before opening the transaction.
    const sessionRaw = window.localStorage.getItem(SESSION_LS_KEY);
    const gradeLogRaw = window.localStorage.getItem(GRADE_LOG_LS_KEY);

    // Single readwrite transaction: set the flag + copy data atomically.
    // If another tab races and the tx fails, the next open will retry.
    const tx = db.transaction(STORE_NAME, "readwrite");
    // Watch the end of the transaction before anything can abort or fail it,
    // including the early tx.abort() below (#2498).
    const done = tx.done;
    done.catch(() => {});
    const store = tx.store;

    // Re-check inside the transaction to close the race window.
    const flagInTx: unknown = await store.get(MIGRATION_FLAG_KEY);
    if (flagInTx === true) {
      tx.abort();
      return;
    }

    await store.put(true, MIGRATION_FLAG_KEY);
    if (sessionRaw !== null) {
      await store.put(sessionRaw, SESSION_LS_KEY);
    }
    if (gradeLogRaw !== null) {
      await store.put(gradeLogRaw, GRADE_LOG_LS_KEY);
    }
    await done;

    // Only delete from localStorage after the IDB write committed.
    if (sessionRaw !== null) {
      window.localStorage.removeItem(SESSION_LS_KEY);
    }
    if (gradeLogRaw !== null) {
      window.localStorage.removeItem(GRADE_LOG_LS_KEY);
    }
  } catch (err) {
    console.warn("[poke-memory] migrateFromLocalStorage failed:", err);
    idbAvailable = false;
  }
}

export const PENDING_QUEUE_SWEEP_FLAG_KEY = "pending_queue_sweep_v1";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FSRS_STATE_LABELS = new Set(["new", "learning", "review", "relearning"]);

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isIsoCalendarDate(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function isLivePendingQueueEntry(item: unknown): boolean {
  if (typeof item !== "object" || item === null || Array.isArray(item)) return false;
  const rec = item as Record<string, unknown>;
  if (
    typeof rec.id !== "number" ||
    !Number.isFinite(rec.id) ||
    typeof rec.cardType !== "string" ||
    !isKnownCardType(rec.cardType) ||
    typeof rec.subjectKey !== "string" ||
    rec.subjectKey.length === 0 ||
    typeof rec.state !== "object" ||
    rec.state === null ||
    Array.isArray(rec.state)
  ) {
    return false;
  }
  const state = rec.state as Record<string, unknown>;
  if (
    !isNonNegativeFinite(state.stability) ||
    !isNonNegativeFinite(state.difficulty) ||
    !isNonNegativeFinite(state.elapsedDays) ||
    !isNonNegativeFinite(state.scheduledDays) ||
    !isNonNegativeFinite(state.reps) ||
    !isNonNegativeFinite(state.lapses) ||
    typeof state.fsrsState !== "string" ||
    !FSRS_STATE_LABELS.has(state.fsrsState) ||
    !isIsoCalendarDate(state.dueDate) ||
    (state.lastReview !== null && !isIsoCalendarDate(state.lastReview)) ||
    (state.firstSeen !== null && !isIsoCalendarDate(state.firstSeen)) ||
    (state.learningStep !== null && !isNonNegativeFinite(state.learningStep)) ||
    (state.stepStartedAt !== null && !isNonNegativeFinite(state.stepStartedAt)) ||
    (state.hiddenSince !== null && !isIsoCalendarDate(state.hiddenSince)) ||
    typeof state.seenInPasture !== "boolean"
  ) {
    return false;
  }
  // Brand-new cards and new cards in Anki learning steps (fsrsState "new",
  // lastReview null) hold 0/0 until first graduation; every other card must
  // satisfy the scheduler's FSRS bounds (stability >= 1e-3, difficulty in [1, 10]).
  if (
    state.fsrsState === "new" &&
    state.lastReview === null &&
    state.stability === 0 &&
    state.difficulty === 0
  ) {
    return true;
  }
  return !isFsrsInvalidState(state as unknown as ReviewState);
}

/**
 * Pure decision rule for the one-time upgrade sweep (#2373): an IndexedDB
 * pending-grade queue should be deleted unless `localStorage` holds a valid,
 * non-empty pending-grade queue. Absent, empty (`[]`), non-array, or malformed
 * `localStorage` values do not represent a live queue and must not protect an
 * orphaned IndexedDB copy from cleanup.
 */
export function shouldDeleteOrphanedQueue(lsPendingQueueRaw: string | null): boolean {
  if (lsPendingQueueRaw === null) return true;
  try {
    const parsed: unknown = JSON.parse(lsPendingQueueRaw);
    return !Array.isArray(parsed) || !parsed.some(isLivePendingQueueEntry);
  } catch {
    return true;
  }
}

/**
 * One-time idempotent sweep for devices upgrading past #2366 (#2373).
 *
 * Pre-#2366 resets and account deletions cleared localStorage but left the
 * IndexedDB copy of `KEY_PENDING_GRADE_QUEUE` behind. Runs at most once per
 * device (guarded atomically inside a single readwrite transaction by
 * `PENDING_QUEUE_SWEEP_FLAG_KEY`), revalidating device ownership and the
 * `localStorage` queue state inside the transaction immediately before
 * deletion so a newly mirrored live queue or concurrent account switch is
 * never clobbered. Never flips `idbAvailable` on error so a transient sweep
 * failure cannot hide the user's review session.
 */
export async function sweepOrphanedPendingQueueOnce(): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !idbAvailable ||
    pageIsStale() ||
    switchUnderWay() !== null
  ) {
    return false;
  }

  const ownerBefore = storedOwner();

  try {
    const db = await openAppDb();
    const alreadyDone: unknown = await idbReadKey(db, PENDING_QUEUE_SWEEP_FLAG_KEY);
    if (alreadyDone === true) return false;

    const tx = db.transaction(STORE_NAME, "readwrite");
    const done = tx.done;
    done.catch(() => {});
    const store = tx.store;

    const flagInTx: unknown = await store.get(PENDING_QUEUE_SWEEP_FLAG_KEY);
    if (flagInTx === true) {
      tx.abort();
      return false;
    }

    // Revalidate ownership and live localStorage queue AFTER all awaits,
    // immediately before issuing writes on the open readwrite transaction, so
    // a newly mirrored live queue or concurrent account switch is never wiped.
    if (pageIsStale() || switchUnderWay() !== null || storedOwner() !== ownerBefore) {
      tx.abort();
      return false;
    }

    let lsPendingQueueRaw: string | null;
    try {
      lsPendingQueueRaw = window.localStorage.getItem(KEY_PENDING_GRADE_QUEUE);
    } catch {
      // localStorage inaccessible (e.g. Safari ITP): abort without stamping
      // the flag so a future healthy load can still sweep.
      tx.abort();
      return false;
    }

    const shouldDelete = shouldDeleteOrphanedQueue(lsPendingQueueRaw);
    const putFlag = store.put(true, PENDING_QUEUE_SWEEP_FLAG_KEY);
    putFlag.catch(() => {});
    let delQueue: Promise<void> | null;
    try {
      delQueue = shouldDelete ? store.delete(KEY_PENDING_GRADE_QUEUE) : null;
      delQueue?.catch(() => {});
    } catch (err) {
      abortTxQuietly(tx);
      throw err;
    }
    await putFlag;
    if (delQueue !== null) await delQueue;
    await done;
    return shouldDelete;
  } catch (err) {
    console.warn("[poke-memory] sweepOrphanedPendingQueueOnce failed:", err);
    return false;
  }
}
