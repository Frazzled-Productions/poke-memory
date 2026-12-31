## 1. Regression tests

- [x] 1.1 Add failing regression tests in `lib/stats/derive.test.ts`, `lib/stats/legStatus.test.ts`, `app/pokedex/page.test.tsx`, and `components/pokedex/PokemonDetailDisclosure.firstStep.test.tsx` proving a first-learning-step card (`firstSeen` set, `lastReview` null) read as locked and hid the first-reviewed date.

## 2. Implementation

- [x] 2.1 Add `hasBeenSeen(state)` and update `classifyCard` in `lib/stats/derive.ts`.
- [x] 2.2 Delegate `computeSpeciesLegStatuses` in `lib/stats/legStatus.ts` to `classifyCard`.
- [x] 2.3 Reuse `classifyCard(card) !== "locked"` for the Pokédex header introduced count in `app/pokedex/page.tsx`.
- [x] 2.4 Add a 1,000-iteration seeded property test covering `classifyCard`, `computeSpeciesLegStatuses`, `nextReview`, and Pasture `nextArrivals`.

## 3. Verification

- [x] 3.1 Run `openspec validate fix-first-learning-step-status-2344 --strict`, `npm run lint`, `npm run typecheck`, Knip, `jscpd`, Vitest, and 100% diff coverage.
