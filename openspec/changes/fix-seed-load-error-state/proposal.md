# Proposal: Show accessible retry error state when seed load fails on Pokédex and Pasture (#2342)

## Why
`SeedProvider` surfaces `error` and `retry()` when `loadSeed()` rejects, but previously only `ReviewSession` read them. `app/pokedex/page.tsx`, `app/pasture/page.tsx`, and `app/pasture/[biome]/page.tsx` read `seed` alone and waited indefinitely while it stayed `null`, leaving players on an endless Pokédex skeleton or a blank Pasture / biome page with no error message or retry button.

## What Changes
- Extract pure `resolveSeedLoadPhase` in `lib/pokemon/seedLoadViewState.ts` so every page resolves `"error" | "loading" | "ready"` through one source of truth.
- Extract shared accessible `<SeedLoadError onRetry={...} />` in `components/ui/SeedLoadError.tsx` reusing the existing `practice.seedLoadError*` message keys across all four supported locales (`en`, `ja`, `zh-Hans`, `zh-Hant`) and adopt it in `ReviewSession`, Pokédex, Pasture, and the Pasture biome view.
- Keep unknown-biome 404 handling ahead of the seed error check on `/pasture/[biome]`.
- Add RED-before-GREEN component regression tests in all three page test suites (all 4 locales) and a 300-seed deterministic invariant suite in `lib/pokemon/seedLoadViewState.invariant.test.ts`.

## Non-Goals
- No changes to `loadSeed`, `loadLocaleNames`, or `loadFlavorTexts` retry caching (tracked separately in #2350).
- No new routes, navigation tabs, settings toggles, or speculative UI chrome.
