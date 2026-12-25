/**
 * Module-level singleton for the offline download controller.
 *
 * Lifting the AbortController and progress state out of the OfflineSection
 * component into this module means an in-PWA client-side navigation
 * (which unmounts and remounts the Settings subtree) does NOT abort the
 * download. OfflineSection subscribes on mount and unsubscribes on unmount;
 * the download itself keeps running.
 *
 * Cross-layer note: this file lives in lib/pwa/ (data-coder territory) but
 * is added here by ui-coder as part of the #1180 fix per the AGENTS.md
 * "Cross-layer fixes" carve-out. The root cause is a state-lifecycle bug
 * whose cleanest fix is a shared module outside the component tree.
 *
 * Public API:
 *   startDownload(ids) - begins a precacheAll run; no-op if one is already
 *                         in progress.
 *   stopDownload() - explicitly aborts the active run.
 *   subscribe(listener) - registers a DownloadState listener; returns an
 *                         unsubscribe function. Immediately calls the listener
 *                         with the current state.
 *   isDownloading() - whether a run is in progress in this tab.
 *   getState() - returns the current DownloadState synchronously,
 *                         seeding from localStorage on first call so that
 *                         useState(getState) reflects a prior download on the
 *                         very first render.
 */

import { precacheAll, OFFLINE_DOWNLOADED_AT_KEY, buildPrecacheUrls, OFFLINE_PACK_EXPECTED_BYTES, OFFLINE_SAVE_BUFFER_BYTES, type PrecacheProgress, type PrecacheSummary } from "./precache";
import { computeManifestSignature, parseOfflineManifest, type OfflineManifest } from "./manifestSignature";
import { offlineCount } from "./offlineStore";
import { readLocalStorage } from "@/lib/storage/readLocalStorage";
import { writeLocalStorageRaw } from "@/lib/storage/writeLocalStorage";
import { KEY_OFFLINE_MANIFEST } from "@/lib/storage/keys";
import { getSeedIfLoaded } from "@/lib/pokemon/seed-async";

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export type DownloadState =
  | { phase: "idle" }
  | { phase: "downloading"; progress: PrecacheProgress }
  | { phase: "done"; summary: PrecacheSummary; downloadedAt: string; manifest: OfflineManifest }
  | { phase: "error"; message: string };

// ---------------------------------------------------------------------------
// Module-level singleton state
// ---------------------------------------------------------------------------

let currentState: DownloadState = { phase: "idle" };
let abortController: AbortController | null = null;
const listeners = new Set<(state: DownloadState) => void>();
/** Set to true once seedFromStorage() has run (triggered by getState() or subscribe()). */
let storageSeedDone = false;

function setState(next: DownloadState): void {
  currentState = next;
  for (const listener of listeners) {
    listener(next);
  }
}

/**
 * Lazily seed the singleton from localStorage on first access.
 *
 * Called by both getState() and subscribe() so the first caller - whether
 * the useState initialiser or the subscribe effect - gets correct state.
 *
 * The module may be imported in a server context (during SSR) where
 * `window` / `localStorage` are unavailable; the typeof guard ensures it
 * no-ops safely. Runs at most once per page load.
 *
 * Only mutates currentState when the phase is still "idle" - an active or
 * completed download from this session takes precedence.
 */
function seedFromStorage(): void {
  if (storageSeedDone) return;
  storageSeedDone = true;

  if (currentState.phase !== "idle") return;

  // The stored value is a raw ISO timestamp string (not JSON-encoded), so we
  // pass it through without JSON.parse. SSR returns null (window undefined).
  const at = readLocalStorage(OFFLINE_DOWNLOADED_AT_KEY, (raw) => raw, null);
  if (at !== null) {
    // Read the persisted manifest (may be absent for downloads predating #1539).
    const rawManifest = readLocalStorage(KEY_OFFLINE_MANIFEST, (raw) => raw, null);
    const manifest = parseOfflineManifest(rawManifest) ?? getCurrentManifest();
    currentState = {
      phase: "done",
      summary: { totalRequested: 0, downloaded: 0, skipped: 0, failed: 0 },
      downloadedAt: at,
      manifest,
    };
  }
}

/**
 * The manifest for the current asset set - computed lazily once the seed has
 * loaded. Memoised so repeated calls are O(1). Used as a fallback when a
 * download timestamp exists but no persisted manifest (e.g. a download
 * predating #1539), and written to storage after each new download. Exported
 * so `OfflineSection` can compare without recomputing.
 *
 * Falls back to { signature: "", count: 0 } when the seed is not yet loaded;
 * OfflineSection only accesses this after the seed is available (it renders
 * inside <SeedProvider>).
 */
let _currentManifestCache: OfflineManifest | null = null;

export function getCurrentManifest(): OfflineManifest {
  if (_currentManifestCache !== null) return _currentManifestCache;
  const seed = getSeedIfLoaded();
  if (!seed) return { signature: "", count: 0 };
  const ids = seed.seedPokemon.filter((p) => p.isDefaultForm).map((p) => p.id);
  _currentManifestCache = {
    signature: computeManifestSignature(buildPrecacheUrls(ids)),
    count: ids.length,
  };
  return _currentManifestCache;
}

/**
 * @deprecated Use `getCurrentManifest()`. This re-export exists only to avoid
 * breaking tests that import `CURRENT_MANIFEST` directly; it returns the
 * lazily-computed manifest.
 *
 * @internal - will be removed once the test is updated.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const CURRENT_MANIFEST: OfflineManifest = new Proxy({} as OfflineManifest, {
  get(_target, prop) {
    return getCurrentManifest()[prop as keyof OfflineManifest];
  },
});

// ---------------------------------------------------------------------------
// Storage headroom check
// ---------------------------------------------------------------------------

/**
 * Result of a pre-flight storage headroom check.
 *
 * `hasHeadroom` - true when enough free space is available to start the
 *   download without risking QuotaExceededError on concurrent saves.
 * `freeBytes` - the available quota minus current usage, in bytes.
 * `requiredBytes` - the expected pack size + save buffer in bytes.
 *
 * Returns `null` when `navigator.storage.estimate()` is unavailable (e.g.
 * some older browsers). The caller must treat `null` as "proceed" - we should
 * never block a download solely because the API is absent.
 */
export type StorageHeadroomResult = {
  hasHeadroom: boolean;
  freeBytes: number;
  requiredBytes: number;
} | null;

/**
 * Read `navigator.storage.estimate()` and compare the remaining headroom
 * against the expected offline pack size plus a safety buffer for concurrent
 * saves.
 *
 * Returns `null` if the Storage API is unavailable (fall back to proceed).
 * Rejects only on unexpected thrown errors; quota-API absence is handled
 * gracefully with a `null` return.
 */
export async function checkStorageHeadroom(): Promise<StorageHeadroomResult> {
  if (typeof navigator === "undefined") return null;
  if (!("storage" in navigator) || !("estimate" in navigator.storage)) return null;

  let estimate: StorageEstimate;
  try {
    estimate = await navigator.storage.estimate();
  } catch {
    // API threw unexpectedly - treat as "no data, proceed".
    return null;
  }

  const { usage, quota } = estimate;
  if (usage === undefined || quota === undefined) return null;

  const freeBytes = quota - usage;
  const requiredBytes = OFFLINE_PACK_EXPECTED_BYTES + OFFLINE_SAVE_BUFFER_BYTES;

  return { hasHeadroom: freeBytes >= requiredBytes, freeBytes, requiredBytes };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Returns the current download state synchronously, seeding from localStorage
 * on the first call so that a returning user's prior-download timestamp is
 * reflected on the very first render - no "Download" → "Update" flash.
 *
 * Safe to use as a React `useState` initialiser:
 *   const [state, setState] = useState(getState);
 *
 * SSR note: `seedFromStorage` short-circuits when `window` is unavailable, so
 * the server always returns `{ phase: "idle" }`. The client's `useState`
 * initialiser runs after React has committed the server HTML and will return
 * the localStorage-seeded value. This is the same pattern used by the pre-PR
 * version of OfflineSection.tsx and is safe for a `"use client"` component.
 */
export function getState(): DownloadState {
  seedFromStorage();
  return currentState;
}

/**
 * True while this tab is downloading the offline pack. The run lives in this
 * module, so a reload ends it: `ServiceWorkerProvider` holds updates back (#2356).
 */
export function isDownloading(): boolean {
  return currentState.phase === "downloading";
}

/**
 * Subscribe to state changes. The listener is called immediately with
 * the current state, and again on every subsequent transition.
 *
 * Also calls seedFromStorage() (idempotent) so that a completed download
 * from a previous page load is reflected even if the subscribe effect
 * fires before getState() has been called.
 *
 * Returns an unsubscribe function that removes the listener.
 */
export function subscribe(listener: (state: DownloadState) => void): () => void {
  seedFromStorage();
  listeners.add(listener);
  listener(currentState); // immediate snapshot
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Start the download if one is not already in progress.
 *
 * @param ids         - Species IDs to pre-cache.
 */
export async function startDownload(ids: number[]): Promise<void> {
  if (currentState.phase === "downloading") return;

  const controller = new AbortController();
  abortController = controller;

  setState({
    phase: "downloading",
    progress: { done: 0, total: 0, bytesSoFar: 0 },
  });

  try {
    const summary = await precacheAll({
      ids,
      signal: controller.signal,
      onProgress: (progress: PrecacheProgress) => {
        // Guard: a stopDownload() call may have raced with this callback.
        if (controller.signal.aborted) return;
        setState({ phase: "downloading", progress });
      },
    });

    if (controller.signal.aborted) {
      // Explicit user abort - return to idle so they can restart.
      setState({ phase: "idle" });
      abortController = null;
      return;
    }

    // Total-failure guard: nothing downloaded and at least one failure means
    // the Cache API is likely unavailable. Do NOT write the timestamp.
    if (summary.downloaded === 0 && summary.failed > 0) {
      setState({
        phase: "error",
        message: "Download failed. Check your connection and try again.",
      });
      abortController = null;
      return;
    }

    const downloadedAt = new Date().toISOString();
    // writeLocalStorageRaw swallows errors - download result is recorded
    // best-effort; the UI still transitions to "done" even if storage fails.
    writeLocalStorageRaw(OFFLINE_DOWNLOADED_AT_KEY, downloadedAt);

    // Persist the manifest signature alongside the timestamp (#1539).
    const manifest = getCurrentManifest();
    try {
      writeLocalStorageRaw(KEY_OFFLINE_MANIFEST, JSON.stringify(manifest));
    } catch {
      // Best-effort; non-fatal if localStorage is full.
    }

    setState({ phase: "done", summary, downloadedAt, manifest });
    abortController = null;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      setState({ phase: "idle" });
      abortController = null;
      return;
    }
    setState({
      phase: "error",
      message: err instanceof Error ? err.message : "Unknown error",
    });
    abortController = null;
  }
}

/**
 * Explicitly abort an in-progress download.
 * The state will transition to "idle" once the abort propagates through
 * the precacheAll loop.
 */
export function stopDownload(): void {
  abortController?.abort();
}

/**
 * Immediately reset the singleton to idle and notify all subscribers.
 *
 * Used by the "Delete offline cache" flow after the cached bytes have been
 * removed and the localStorage keys cleared. The reseed guard (`storageSeedDone`)
 * is also cleared so that `seedFromStorage()` re-runs on the next `getState()`
 * or `subscribe()` call - but since the localStorage keys were just removed,
 * it will find nothing and stay idle.
 *
 * Safe to call at any phase - a no-op if already idle.
 */
export function resetToIdle(): void {
  if (currentState.phase === "idle") return;
  // Allow seedFromStorage to re-run (it will find no timestamp and stay idle).
  storageSeedDone = false;
  setState({ phase: "idle" });
}

/**
 * Reconcile the in-memory download state against the actual IndexedDB contents.
 *
 * This guards against the post-migration state where:
 *   - localStorage (and therefore `seedFromStorage()`) says the pack is "done", but
 *   - the IndexedDB `offline-pack` store is empty because the SW's activate handler
 *     deleted the legacy Cache Storage buckets before the user had a chance to
 *     re-download into IndexedDB.
 *
 * Resolution:
 *   - If phase is "done" AND `offlineCount()` returns 0, reset to idle and clear
 *     the stale localStorage keys so `OfflineSection` shows the Download button.
 *   - If IDB is unavailable or `offlineCount()` throws, do NOT reset - never wipe
 *     a valid "done" state on a transient IDB error.
 *   - If IDB has entries (count > 0), leave state unchanged.
 *   - If phase is anything other than "done", this is a no-op.
 *
 * This function is async and must be called after `seedFromStorage()` has run
 * (i.e. after `getState()` or `subscribe()` has been called). The reconciliation
 * MUST NOT block the initial render - call it in a non-blocking `useEffect`.
 *
 * A brief "done" → "idle" transition on the first post-migration page load is
 * intentional and acceptable.
 */
export async function reconcileWithStorage(): Promise<void> {
  // Only relevant when the manifest claims a completed download.
  if (currentState.phase !== "done") return;

  let count: number;
  try {
    count = await offlineCount();
  } catch {
    // IDB unavailable or errored - preserve the existing "done" state.
    return;
  }

  // Re-check the phase after the async IDB call. A concurrent startDownload()
  // or stopDownload() may have changed it while we awaited.
  if (currentState.phase !== "done") return;

  if (count > 0) {
    // IDB has entries - state is consistent, nothing to do.
    return;
  }

  // IDB is confirmed empty but localStorage claimed "done". This means the
  // offline pack data is missing (e.g. the SW migration deleted the old Cache
  // Storage buckets but the user never re-downloaded into IndexedDB). Reset.
  try {
    localStorage.removeItem(OFFLINE_DOWNLOADED_AT_KEY);
    localStorage.removeItem(KEY_OFFLINE_MANIFEST);
  } catch {
    // localStorage unavailable - non-fatal.
  }

  // Allow seedFromStorage to re-run (it will find no timestamp and stay idle).
  storageSeedDone = false;
  setState({ phase: "idle" });
}

/**
 * Reset the controller state back to idle.
 * Used in tests to clear singleton state between test cases.
 * Do NOT call from production code.
 *
 * @internal
 */
export function _resetForTesting(): void {
  abortController?.abort();
  abortController = null;
  listeners.clear();
  currentState = { phase: "idle" };
  storageSeedDone = false;
  _currentManifestCache = null;
}
