# Tasks

- [x] Reproduce all 3 sticky-failure defects plus the synchronous loader throw bug with RED-before-GREEN Vitest tests in `seed-async.test.ts`, `localeNames.test.ts`, `facts.test.ts`, and `asyncCache.invariant.test.ts`.
- [x] Extract pure single-flight retryable cache `createAsyncCache` in `lib/pokemon/asyncCache.ts` (with deferred microtask invocation so sync throws never stick in `inFlight`) and wire `seed-async.ts`, `localeNames.ts`, and `facts.ts`.
- [x] Add 300-seed deterministic invariant suite (covering async rejections, synchronous throws, concurrent callers, `reset()`, and `prime()`) in `lib/pokemon/asyncCache.invariant.test.ts`.
- [x] Coordinate OpenSpec delta with merged #2533 (`SeedProvider` + `<SeedLoadError>` consumers) and verify 2 local mutation kills, OpenSpec strict validation + simulated archive, lint, typecheck, gitleaks, Knip, jscpd, and 100% diff coverage.
