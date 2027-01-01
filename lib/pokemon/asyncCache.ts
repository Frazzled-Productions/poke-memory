/**
 * lib/pokemon/asyncCache.ts
 *
 * Pure single-flight in-memory cache for runtime JSON loaders (`loadSeed`,
 * `loadLocaleNames`, `loadFlavorTexts`).
 *
 * Guarantees (#2350):
 * - Concurrent callers while a load is in flight share one fetcher invocation.
 * - Successful loads are cached until `reset()` is called.
 * - Failed loads (network error, HTTP error, parse error, or builder throw)
 *   NEVER poison the cache or leave a rejected in-flight promise behind; the
 *   next call always retries cleanly.
 * - Soft-fallback loaders (`options.onError`) resolve the failed attempt to a
 *   fresh fallback without caching it; hard-failure loaders rethrow.
 * - Identity check (`inFlight === promise`) prevents a stale in-flight fetch
 *   from overwriting state after `reset()` or `prime()`.
 */

export function createAsyncCache<T>(
  fetcher: () => Promise<T>,
  options?: { onError?: (err: unknown) => T },
) {
  let cache: T | null = null;
  let inFlight: Promise<T> | null = null;

  function load(): Promise<T> {
    if (cache !== null) return Promise.resolve(cache);
    if (inFlight !== null) return inFlight;

    let current: Promise<T> | null = null;
    // Defer fetcher() by one microtask so `current` and `inFlight` are always
    // assigned before a synchronous throw inside fetcher() can trigger finally.
    const promise = Promise.resolve()
      .then(() => fetcher())
      .then(
        (value) => {
          if (inFlight === current) {
            cache = value;
          }
          return value;
        },
        (err: unknown) => {
          if (options?.onError !== undefined) {
            return options.onError(err);
          }
          throw err;
        },
      )
      .finally(() => {
        if (inFlight === current) {
          inFlight = null;
        }
      });

    current = promise;
    inFlight = promise;
    return promise;
  }

  return {
    load,
    getIfLoaded: (): T | null => cache,
    reset: (): void => {
      cache = null;
      inFlight = null;
    },
    prime: (value: T): void => {
      cache = value;
      inFlight = null;
    },
  };
}
