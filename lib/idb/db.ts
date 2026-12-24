import { openDB, type IDBPDatabase } from "idb";
import { KEY_REVIEW_SESSION, KEY_GRADE_LOG } from "@/lib/storage/keys";

// Module-level availability flag. Set to false on the first open() failure
// so subsequent calls fall back to localStorage gracefully.
let idbAvailable = true;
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
      upgrade(db, oldVersion) {
        // Create kv store on fresh install or upgrade from before v1.
        if (oldVersion < 1) {
          db.createObjectStore(STORE_KV);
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

/** Returns true when IndexedDB opened successfully. */
export function isIdbAvailable(): boolean {
  return idbAvailable;
}

/** Gets a value from the kv store. Returns null when unavailable or missing. */
export async function idbGet(key: string): Promise<string | null> {
  if (typeof window === "undefined" || !idbAvailable) return null;
  try {
    const db = await openAppDb();
    const val: unknown = await db.get(STORE_NAME, key);
    return typeof val === "string" ? val : null;
  } catch (err) {
    console.warn("[poke-memory] idbGet failed:", err);
    idbAvailable = false;
    return null;
  }
}

/**
 * Gets a value from the kv store and says how it went, for a caller that must not
 * mistake a failed read for a missing value. Unlike `idbGet`, it tries even when
 * an earlier failure turned IndexedDB off, and a failed read does not turn it off.
 *
 * "unavailable" means the database could not be opened twice running, which is
 * how a browser with no IndexedDB answers.
 */
export async function idbTryGet(
  key: string,
): Promise<{ status: "ok"; value: string | null } | { status: "failed" | "unavailable" }> {
  let db: IDBPDatabase;
  const wasAvailable = idbAvailable;
  const open = async () => openAppDb();
  try {
    db = await open().catch(open);
  } catch {
    return { status: "unavailable" };
  }
  idbAvailable = wasAvailable;
  try {
    const value: unknown = await db.get(STORE_NAME, key);
    return { status: "ok", value: typeof value === "string" ? value : null };
  } catch (err) {
    console.warn("[poke-memory] idbTryGet failed:", err);
    return { status: "failed" };
  }
}

/**
 * Turns IndexedDB back on after a failure, as a page load would. Only for a page
 * where nothing on screen was built from the failed read: Practice, for one,
 * would save its stand-in session over the real one.
 */
export function idbReconnect(): void {
  idbAvailable = true;
}

/** Puts a string value into the kv store. No-ops on failure. */
export async function idbSet(key: string, value: string): Promise<void> {
  if (typeof window === "undefined" || !idbAvailable) return;
  try {
    const db = await openAppDb();
    await db.put(STORE_NAME, value, key);
  } catch (err) {
    console.warn("[poke-memory] idbSet failed:", err);
    idbAvailable = false;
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
  const wasAvailable = idbAvailable;
  let opened = false;
  try {
    const db = await openAppDb();
    opened = true;
    await db.put(STORE_NAME, value, key);
    idbAvailable = true;
    return "ok";
  } catch (err) {
    console.warn("[poke-memory] idbTrySet failed:", err);
    idbAvailable = wasAvailable;
    return wasAvailable || opened ? "failed" : "unavailable";
  }
}

/** Deletes a key from the kv store. No-ops on failure. */
export async function idbDelete(key: string): Promise<void> {
  if (typeof window === "undefined" || !idbAvailable) return;
  try {
    const db = await openAppDb();
    await db.delete(STORE_NAME, key);
  } catch (err) {
    console.warn("[poke-memory] idbDelete failed:", err);
    idbAvailable = false;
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
    const alreadyDone: unknown = await db.get(STORE_NAME, MIGRATION_FLAG_KEY);
    if (alreadyDone === true) return;

    // Read both values from localStorage before opening the transaction.
    const sessionRaw = window.localStorage.getItem(SESSION_LS_KEY);
    const gradeLogRaw = window.localStorage.getItem(GRADE_LOG_LS_KEY);

    // Single readwrite transaction: set the flag + copy data atomically.
    // If another tab races and the tx fails, the next open will retry.
    const tx = db.transaction(STORE_NAME, "readwrite");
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
    await tx.done;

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
