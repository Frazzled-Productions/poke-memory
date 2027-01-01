## Why

In `components/pokedex/PokedexFiltered.tsx`, the 150 ms search debounce timer captured the URL filters from the render when the player typed and was never cancelled on filter changes or unmount (#2345). As a result:

1. Typing a search query and tapping a filter or sort chip within 150 ms first dropped the query and then let the stale timer overwrite the newly toggled filter/sort (`router.replace` received `/pokedex?type=fire` then `/pokedex?q=bul`).
2. Typing a search query and navigating away (for example tapping a Pokémon tile) within 150 ms still fired `router.replace("/pokedex?q=bul")` after unmount, pulling the player back to the Pokédex grid.

## What Changes

- `lib/pokedex/urlState.ts`: new pure core module (`SEARCH_DEBOUNCE_MS`, `buildPokedexUrl`, `createPokedexUrlState`, `reducePokedexUrlState`) managing Pokédex URL transitions deterministically. Any immediate filter or sort action cancels a pending debounce timer and commits both the latest typed query and the updated filter/sort in one URL replace; a firing debounce always builds from the latest state (including external URL syncs); unmounting cancels any pending timer and suppresses further navigations.
- `components/pokedex/PokedexFiltered.tsx`: replace inline `buildUrl` and stale closure callbacks with the pure state machine (`urlStateRef` + `useLatestRef(router)`), adding a mount/unmount cleanup effect that cancels any pending debounce on unmount and an external URL sync effect. Removes the `eslint-disable-next-line react-hooks/exhaustive-deps` suppression.
- `components/pokedex/PokedexFiltered.test.tsx` and `lib/pokedex/urlState.invariant.test.ts`: add failing-first component regression tests covering all filter/sort axes + unmount cleanup, plus a 300-seed deterministic property/invariant suite over interleaved search, filter, external-sync, clock-advance, and unmount sequences.

## Capabilities

### Modified Capabilities

- `pokedex-and-pasture`: update the Pokédex search debounce requirement so filter/sort changes within 150 ms cancel the pending timer and keep both query and filter, and unmounting cancels the timer without calling `router.replace`.

## Also touches

- Review and quiz screens (home): no change, because only Pokédex URL state changes.
- Pokédex: search debounce now reconciles with all filter and sort actions and cleans up on unmount.
- Pasture: no change, because Pasture search does not write to the URL.
- Stats: no change, because Stats does not use Pokédex URL state.
- Journey: no change, because Journey does not use Pokédex URL state.
- Settings: no change, because Settings does not use Pokédex URL state.
- What's new: no change, because release notes are assembled from the changelog fragment.
- Guest mode (localStorage): no change, because sort persistence via `KEY_POKEDEX_SORT` is unchanged.
- Cloud sync and database migrations (D1/Supabase, both projects): no change, because Pokédex filters are URL-only.
- Superuser mode and QA-seed scenarios: no change, because `pretendAllMastered` mastery locking is untouched.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no change, because no copy is added or modified.
- Push notifications and the service worker (offline): no change, because no network or SW cache path changes.
- Sign-in: no change, because auth is untouched.
- Privacy notice and sub-processors: no change, because no data handling changes.
- Accessibility (keyboard, screen reader, reduced motion): no change, because no DOM or interactive control changes.
- README screenshots: no change, because Pokédex visuals are unchanged.
- Changelog fragments and the release: adds one `fixed` fragment in `changelog.d/unreleased/2345-pokedex-search-debounce.md`.
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- Clearing local search input when following the empty-state link to `/pokedex` (#2291).
- Any new UI chrome, controls, or copy.

## Owner decisions

- 31 December 2026: Zero Known Bugs Policy and Anti-Feature-Slop Guardrails (Fraser) - fix confirmed bug #2345 on a fresh Draft `[Fixer]` PR targeting `qa` with pure-core invariant tests and zero unsolicited UI changes.

## Removes

Removes the inline `buildUrl` helper and the incomplete `eslint-disable-next-line react-hooks/exhaustive-deps` dependency array in `components/pokedex/PokedexFiltered.tsx`, superseded by `lib/pokedex/urlState.ts`.

## Clarifications

None needed on 31 December 2026: issue #2345 gives the exact reproduction and expected behaviour for both defects.
