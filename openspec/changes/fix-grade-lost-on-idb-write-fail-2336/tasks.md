# Tasks

- [x] Reproduce #2336 with failing regression tests in `lib/gradelog/persistence.test.ts` for `appendGradeEntry`, `removeGradeEntry`, and `saveGradeLog` when `IDBObjectStore.put` fails.
- [x] Add pure module `lib/gradelog/fallback.ts` (`reconcileGradeLogStores`, `resolveFallbackBase`) with unit tests and a 1,000-iteration deterministic seeded property test in `lib/gradelog/fallback.test.ts`.
- [x] Wire fallback base preservation, reload reconciliation, and `saveGradeLog` post-await fallback into `lib/gradelog/persistence.ts`.
- [x] Kill 3 local mutation checks and verify 100% diff coverage, `npm run lint`, `npm run typecheck`, `knip`, `jscpd`, and `openspec validate --strict`.
