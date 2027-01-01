# Tasks

- [x] Reproduce #2336 with failing regression tests in `lib/gradelog/persistence.test.ts` for `appendGradeEntry`, `removeGradeEntry` (including failed undo followed by reload), concurrent second-tab fallback append between snapshot and IDB commit, and `saveGradeLog` when `IDBObjectStore.put` fails.
- [x] Add pure module `lib/gradelog/fallback.ts` (`reconcileGradeLogStores`, `resolveFallbackBase`, `buildNextFallbackRecord`) with unit tests and a 1,000-iteration deterministic seeded property test in `lib/gradelog/fallback.test.ts` covering appends, undos, failures, and reloads.
- [x] Wire fallback base preservation, tombstone/authoritative reload reconciliation, snapshot-guarded fallback clearing, and `saveGradeLog` post-await fallback into `lib/gradelog/persistence.ts`.
- [x] Kill local mutation checks and verify 100% diff coverage, `npm run lint`, `npm run typecheck`, `knip`, `jscpd`, `gitleaks`, and `openspec validate --strict`.
