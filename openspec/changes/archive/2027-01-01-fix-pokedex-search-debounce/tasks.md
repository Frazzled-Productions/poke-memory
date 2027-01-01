## 1. Failing regression tests

- [x] 1.1 Add failing-first Vitest regression tests in `components/pokedex/PokedexFiltered.test.tsx` proving that on `origin/qa`, toggling a filter or sort within 150 ms of typing drops `q` and lets the stale debounce overwrite the filter, and unmounting within 150 ms still fires `router.replace`; verified all 6 failed red before the fix.

## 2. Pure URL state machine and PokedexFiltered cleanup

- [x] 2.1 Add pure core `lib/pokedex/urlState.ts` (`SEARCH_DEBOUNCE_MS`, `buildPokedexUrl`, `createPokedexUrlState`, `reducePokedexUrlState`) and 300-seed property/invariant suite `lib/pokedex/urlState.invariant.test.ts`; verified 6/6 tests pass across 300 seeds.
- [x] 2.2 Wire `components/pokedex/PokedexFiltered.tsx` to `reducePokedexUrlState` with `useLatestRef(router)` and unmount cleanup, removing the inline `buildUrl` and `eslint-disable` suppression; verified all 48 tests in `PokedexFiltered.test.tsx` and all 15 Pokédex test files pass.

## 3. Mutation checks, OpenSpec, changelog, and verification

- [x] 3.1 Kill local mutants in `lib/pokedex/urlState.ts` (`timer: "none"` on filter commit) and `components/pokedex/PokedexFiltered.tsx` (no-op unmount cleanup), confirm both fail tests, and revert cleanly.
- [x] 3.2 Add changelog fragment `changelog.d/unreleased/2345-pokedex-search-debounce.md` (`kind: fixed`) and run `openspec validate fix-pokedex-search-debounce --strict`.
- [x] 3.3 Run `npm run lint`, `npm run typecheck`, Vitest (Pokédex node + jsdom), diff coverage check (100.00%, 155/155 lines), and `gitleaks`.
