## 1. Regression tests

- [x] 1.1 Add failing regression tests in `lib/stats/derive.test.ts`, `lib/stats/per-game.test.ts`, `lib/stats/legStatus.test.ts`, `app/pokedex/page.test.tsx`, and `components/pokedex/PokemonDetailDisclosure.firstStep.test.tsx` exercising Pokédex grid, detail disclosure, and Stats tallies together on the exact same first-Good card state (`firstSeen` set, `lastReview` null).

## 2. Implementation

- [x] 2.1 Add `hasBeenSeen(state)`, update `classifyCard`, and align `computeStats` tallies (`introduced`, `learning`, `locked`, `perGeneration`, `perType`) in `lib/stats/derive.ts` plus `computePerGameStats` in `lib/stats/per-game.ts`.
- [x] 2.2 Delegate `computeSpeciesLegStatuses` in `lib/stats/legStatus.ts` to `classifyCard`.
- [x] 2.3 Reuse `classifyCard(card) !== "locked"` for the Pokédex header introduced count in `app/pokedex/page.tsx`.
- [x] 2.4 Add a 1,000-iteration seeded property test covering `classifyCard`, `computeSpeciesLegStatuses`, `computeStats`, `nextReview`, and Pasture `nextArrivals`.

## 3. Verification

- [x] 3.1 Run local mutation checks, `openspec validate fix-first-learning-step-status-2344 --strict`, `npm run lint`, `npm run typecheck`, Knip, `jscpd`, gitleaks, Vitest, and 100% diff coverage.
