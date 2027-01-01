## Why

In PR #2529 (#2345), `reducePokedexUrlState` accepted every `syncExternal` action unconditionally. Because Next.js App Router's `router.replace()` delivers updated `searchParams` asynchronously, typing `b` (debounce fires `/pokedex?q=b`), typing `bu` and selecting `Fire` (`/pokedex?q=bu&type=fire`), typing `bul`, and then receiving the delayed `q=b` rerender overwrote `types` back to `[]`, so the next debounce emitted `/pokedex?q=bul` and dropped `type=fire`.

## What Changes

- Track `syncedUrl` and an ordered FIFO queue `pendingSelfUrls` in `lib/pokedex/urlState.ts` so `syncExternal` distinguishes stale/current self-navigation echoes from genuine external URL changes (browser back/forward or external links).
- Pass `urlSort` (parsed strictly from `searchParams`, without the `localStorage` sticky-sort fallback) from `components/pokedex/PokedexFiltered.tsx` so stale self-echoes still match even when `localStorage` sort changed in the meantime.
- Add RED-before-GREEN delayed-router-rerender regression tests in `components/pokedex/PokedexFiltered.test.tsx` and update the 300-seed invariant suite in `lib/pokedex/urlState.invariant.test.ts` to model delayed/coalesced self-echoes separately from genuine external URL changes.

## Capabilities

### Modified Capabilities

- `pokedex-and-pasture`: Update `Search filters at once and writes the URL after 150 ms (baseline)` so delayed self-navigation URL echoes are ignored without overwriting newer filter/sort/query state while genuine external URL changes still apply.

## Impact

- `lib/pokedex/urlState.ts`, `components/pokedex/PokedexFiltered.tsx`
- `lib/pokedex/urlState.invariant.test.ts`, `components/pokedex/PokedexFiltered.test.tsx`
- No new UI controls or copy changes.
