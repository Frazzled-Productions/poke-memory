## Why

In PR #2529 (#2345), `reducePokedexUrlState` accepted every `syncExternal` action unconditionally. Because Next.js App Router's `router.replace()` delivers updated `searchParams` asynchronously, typing `b` (debounce fires `/pokedex?q=b`), typing `bu` and selecting `Fire` (`/pokedex?q=bu&type=fire`), typing `bul`, and then receiving the delayed `q=b` rerender overwrote `types` back to `[]`, so the next debounce emitted `/pokedex?q=bul` and dropped `type=fire`. Moreover, allowing duplicate URLs in `pendingSelfUrls` (such as `gen 1 -> 2 -> 1` or `1 -> 2 -> 1 -> 2`) makes echo matching inherently ambiguous between an earlier duplicate and a coalesced final delivery.

## What Changes

- Track `syncedUrl`, a strictly unique FIFO queue `pendingSelfUrls`, and `deferredSelfUrl` in `lib/pokedex/urlState.ts` via `scheduleSelfNavigation`. Ambiguous repeat writes (matching an already in-flight URL in `pendingSelfUrls` or `syncedUrl` while other writes are in flight) are serialised into `deferredSelfUrl` and flushed inside `syncExternal` once the conflicting entry drains, keeping `pendingSelfUrls` duplicate-free so `indexOf` is always unambiguous regardless of router coalescing or delivery order.
- Pass `urlSort` (parsed strictly from `searchParams`, without the `localStorage` sticky-sort fallback) from `components/pokedex/PokedexFiltered.tsx` so stale self-echoes still match even when `localStorage` sort changed in the meantime.
- Add RED-before-GREEN regression tests covering delayed `q=b` echoes, `1 -> 2 -> 1` with first-`1` delivery before Fire toggle, `1 -> 2 -> 1 -> 2` with skipped first-`1` before Fire toggle, and settled Back navigation in `lib/pokedex/urlState.invariant.test.ts` and `components/pokedex/PokedexFiltered.test.tsx`, with independent delivery-index selection across all 500 seeded sequences.

## Capabilities

### Modified Capabilities

- `pokedex-and-pasture`: Update `Search filters at once and writes the URL after 150 ms (baseline)` so delayed self-navigation URL echoes are ignored without overwriting newer filter/sort/query state, ambiguous repeat writes are serialised, and genuine external URL changes still apply.

## Impact

- `lib/pokedex/urlState.ts`, `components/pokedex/PokedexFiltered.tsx`
- `lib/pokedex/urlState.invariant.test.ts`, `components/pokedex/PokedexFiltered.test.tsx`
- No new UI controls or copy changes.
