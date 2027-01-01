## 1. Regression tests

- [x] 1.1 Reproduce the delayed `q=b` router rerender echo race RED before GREEN in `lib/pokedex/urlState.invariant.test.ts` and `components/pokedex/PokedexFiltered.test.tsx`.

## 2. Implementation

- [x] 2.1 Track `syncedUrl` and `pendingSelfUrls` in `lib/pokedex/urlState.ts` and pass `urlSort` from `components/pokedex/PokedexFiltered.tsx` so stale self-navigation echoes are ignored while genuine external URL changes apply.
- [x] 2.2 Update the 300-seed invariant suite in `lib/pokedex/urlState.invariant.test.ts` to test delayed/coalesced self-echoes separately from genuine external URL changes.

## 3. Verification

- [x] 3.1 Kill 2 local mutations and verify `openspec validate fix-pokedex-delayed-url-echo --strict`, `npm run lint`, `npm run typecheck`, Vitest, 100% diff coverage, Knip, `jscpd`, and `gitleaks`.
