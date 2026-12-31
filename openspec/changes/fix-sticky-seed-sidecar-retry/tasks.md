# Tasks

- [x] Reproduce all 3 sticky-failure defects with RED-before-GREEN Vitest tests in `seed-async.test.ts`, `localeNames.test.ts`, and `facts.test.ts`.
- [x] Extract pure single-flight retryable cache `createAsyncCache` in `lib/pokemon/asyncCache.ts` and wire `seed-async.ts`, `localeNames.ts`, and `facts.ts`.
- [x] Add 300-seed deterministic invariant suite in `lib/pokemon/asyncCache.invariant.test.ts`.
- [x] Verify 2 local mutation kills, OpenSpec strict validation, lint, typecheck, gitleaks, Knip, jscpd, and 100% diff coverage.
