/**
 * lib/pokemon/seedLoadViewState.ts
 *
 * Pure view-state resolver for client pages that depend on `useSeed()` and an
 * asynchronous local session load (Pokédex, Pasture, Pasture biome view; #2342).
 *
 * Contract:
 * - Any confirmed seed-load error surfaces `"error"` immediately so pages
 *   never stay stuck on an endless skeleton or a blank screen.
 * - While the seed is still loading (including after `retry()` clears `error`)
 *   or the page's local session has not finished loading, returns `"loading"`.
 * - Returns `"ready"` only when there is no error, the seed is loaded, and
 *   local page data is ready.
 */

export function resolveSeedLoadPhase(input: {
  readonly seed: unknown;
  readonly error: Error | null;
  readonly dataReady: boolean;
}): "error" | "loading" | "ready" {
  if (input.error !== null) return "error";
  if (input.seed === null || input.seed === undefined || !input.dataReady) {
    return "loading";
  }
  return "ready";
}
