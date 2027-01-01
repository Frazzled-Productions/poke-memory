## 1. Regression tests

- [x] 1.1 Reproduce the delayed `q=b` router rerender echo race and repeated-URL `[1, 2, 1]` coalesced delivery race RED before GREEN in `lib/pokedex/urlState.invariant.test.ts` and `components/pokedex/PokedexFiltered.test.tsx`.

## 2. Implementation

- [x] 2.1 Track `syncedUrl` and `pendingSelfUrls` in `lib/pokedex/urlState.ts` (draining the queue when the latest emitted URL arrives while preserving earliest-match ordered echoes) and pass `urlSort` from `components/pokedex/PokedexFiltered.tsx`.
- [x] 2.2 Update the 300-seed invariant suite and add a 200-seed repeated-URL collision suite in `lib/pokedex/urlState.invariant.test.ts` asserting exact queue consumption and collision handling.

## 3. Verification

- [x] 3.1 Kill 2 local mutations and verify `openspec validate fix-pokedex-delayed-url-echo --strict`, `npm run lint`, `npm run typecheck`, Vitest, 100% diff coverage, Knip, `jscpd`, and `gitleaks`.
