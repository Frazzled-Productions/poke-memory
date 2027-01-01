# Tasks

- [x] Reproduce #2342 with RED-before-GREEN Vitest tests in `app/pokedex/page.test.tsx`, `app/pasture/page.test.tsx`, and `app/pasture/[biome]/page.test.tsx` across all 4 locales.
- [x] Implement pure `resolveSeedLoadPhase` in `lib/pokemon/seedLoadViewState.ts` and 300-seed invariant suite in `lib/pokemon/seedLoadViewState.invariant.test.ts`.
- [x] Extract shared `<SeedLoadError>` in `components/ui/SeedLoadError.tsx` and wire Pokédex, Pasture, Pasture biome view, and `ReviewSession`.
- [x] Verify 2 local mutation kills, OpenSpec strict validation, lint, typecheck, gitleaks, Knip, jscpd, and 100% diff coverage.
