# Proposal: Clear failed seed and sidecar loads so retry can recover (#2350)

## Why
Three runtime JSON loaders previously left failed loads stuck until a full page reload:
1. `loadSeed()` in `lib/pokemon/seed-async.ts` cleared `_loadPromise` on fetch and JSON-parse errors, but not when `buildSeed()` threw, leaving subsequent `retry()` calls permanently returning the cached rejection without re-fetching.
2. `loadLocaleNames()` in `lib/pokemon/localeNames.ts` cached an empty `Map` on failure, leaving every subsequent call returning empty names (English fallback) without re-fetching.
3. `loadFlavorTexts()` in `lib/pokemon/facts.ts` cached an empty `Map` on failure (and flipped `isFlavorTextsReady()` to `true`), leaving Pokédex entries missing until a full reload.

## What Changes
- Extract a single-flight retryable cache primitive `createAsyncCache` in `lib/pokemon/asyncCache.ts` supporting hard-fail (rethrow) and soft-fallback (`onError`) policies, deferring fetcher invocation by one microtask so synchronous throws never trigger `finally` before `inFlight` assignment, always clearing in-flight state in `finally` (with identity guard against `reset()`/`prime()`), and never caching failed results.
- Route `loadSeed`, `loadLocaleNames`, and `loadFlavorTexts` through `createAsyncCache`.
- Add RED-before-GREEN regression tests in `seed-async.test.ts`, `localeNames.test.ts`, and `facts.test.ts`, plus synchronous-throw retry and 300-seed deterministic invariant tests in `lib/pokemon/asyncCache.invariant.test.ts`.

## Non-Goals
- No UI changes (Pokédex/Pasture error UI is tracked in #2342).
- No changes to the seed or sidecar JSON payload schemas.
