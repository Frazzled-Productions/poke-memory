// lib/pokemon/seed-async.ts
// Async seed loader - fetches generated-core.json + generated-chains.json from
// public/pokemon-data/ at runtime so they are NOT bundled into the boot JS.
//
// Pattern mirrors lib/pokemon/localeNames.ts: a module-singleton _cache /
// _loadPromise so concurrent callers share one in-flight fetch.
//
// Visible-error policy: on fetch failure this module THROWS (does not silently
// fall back to empty data). The React SeedContext surfaces the error so the UI
// can show a reload prompt.

import { buildSeed } from "@/lib/pokemon/seed-builder";
import type { SeedData } from "@/lib/pokemon/seed-builder";
import { createAsyncCache } from "@/lib/pokemon/asyncCache";

// Re-export SeedData so consumers can import from one place.
export type { SeedData };

// ---------------------------------------------------------------------------
// Module-level singleton cache
// ---------------------------------------------------------------------------

async function fetchAndBuildSeed(): Promise<SeedData> {
  let coreRes: Response;
  let chainsRes: Response;
  try {
    [coreRes, chainsRes] = await Promise.all([
      fetch("/pokemon-data/generated-core.json", {
        credentials: "same-origin",
      }),
      fetch("/pokemon-data/generated-chains.json", {
        credentials: "same-origin",
      }),
    ]);
  } catch (err) {
    // Network error (offline, DNS failure, etc.)
    throw new Error(
      `Seed fetch failed (network error): ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!coreRes.ok) {
    throw new Error(
      `Seed fetch failed: generated-core.json returned HTTP ${coreRes.status}`,
    );
  }
  if (!chainsRes.ok) {
    throw new Error(
      `Seed fetch failed: generated-chains.json returned HTTP ${chainsRes.status}`,
    );
  }

  let coreData: unknown;
  let chainsData: unknown;
  try {
    [coreData, chainsData] = await Promise.all([
      coreRes.json() as Promise<unknown>,
      chainsRes.json() as Promise<unknown>,
    ]);
  } catch (err) {
    throw new Error(
      `Seed parse failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return buildSeed(coreData, chainsData);
}

const seedCache = createAsyncCache<SeedData>(fetchAndBuildSeed);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Fetch and build the seed data from public/pokemon-data/.
 *
 * Safe to call concurrently - only one network request pair is ever in flight.
 * On success the result is cached and returned on every subsequent call.
 *
 * On any failure (network, HTTP, parse, or `buildSeed` throw) the promise
 * rejects and the in-flight state is cleared so the next call retries cleanly
 * (#2350).
 */
export function loadSeed(): Promise<SeedData> {
  return seedCache.load();
}

/**
 * Synchronous snapshot: returns the cached SeedData if `loadSeed()` has
 * already resolved, or null if loading has not yet completed.
 *
 * Useful for render paths that need to avoid an async boundary (e.g. checking
 * whether the seed is ready before triggering a heavy computation).
 */
export function getSeedIfLoaded(): SeedData | null {
  return seedCache.getIfLoaded();
}

// ---------------------------------------------------------------------------
// Test helpers (reset module-level state between tests)
// ---------------------------------------------------------------------------

/** @internal - test use only. Resets the in-memory cache so tests are isolated. */
export function _resetSeedAsyncCache(): void {
  seedCache.reset();
}

/**
 * @internal - test / non-React priming only.
 * Directly sets the module-level cache so `getSeedIfLoaded()` returns the
 * supplied data and `loadSeed()` short-circuits immediately.
 */
export function _primeSeed(data: SeedData): void {
  seedCache.prime(data);
}
