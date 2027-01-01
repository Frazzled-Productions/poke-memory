## 1. Regression tests

- [x] 1.1 Reproduce the delayed `q=b` echo race, the `gen 1 -> 2 -> 1` premature-drain race, and the `gen 1 -> 2 -> 1 -> 2` skipped-first-`1` premature-drain race RED before GREEN in `lib/pokedex/urlState.invariant.test.ts` and `components/pokedex/PokedexFiltered.test.tsx`.

## 2. Implementation

- [x] 2.1 Track `syncedUrl`, strictly unique `pendingSelfUrls`, and `deferredSelfUrl` in `lib/pokedex/urlState.ts` (serialising ambiguous repeat writes via `scheduleSelfNavigation` and flushing on `syncExternal`) and pass `urlSort` from `components/pokedex/PokedexFiltered.tsx`.
- [x] 2.2 Update the 300-seed and 200-seed invariant suites in `lib/pokedex/urlState.invariant.test.ts` to select delivery indices independently of tail matches and assert strict uniqueness, exact queue parity, and drain convergence.

## 3. Verification

- [x] 3.1 Kill 2 local mutations and verify `openspec validate fix-pokedex-delayed-url-echo --strict`, `npm run lint`, `npm run typecheck`, Vitest, 100% diff coverage, Knip, `jscpd`, and `gitleaks`.
