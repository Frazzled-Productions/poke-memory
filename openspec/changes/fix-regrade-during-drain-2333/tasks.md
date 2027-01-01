# Tasks

- [x] Reproduce #2333 with failing regression tests in `components/sync/usePerGradeSync.test.tsx` for re-grades during in-flight single-card (`ok` and `23514` rejection) and multi-card batch drains.
- [x] Add `lib/sync/pendingQueueReconcile.ts` with `upsertQueuedCard` and `reconcileQueueAfterDrain` keyed by `(cardPushKey, rev)`.
- [x] Wire revision-stamped queue entries and post-drain reconciliation into `lib/sync/usePerGradeSync.ts`, and guard `consecutiveFailuresRef` against counting stale rejections with a surviving newer re-grade.
- [x] Add unit tests and a 1,000-iteration deterministic seeded property test in `lib/sync/pendingQueueReconcile.test.ts`, and kill 2 local mutations.
- [x] Validate OpenSpec (`openspec validate --strict`), lint, typecheck, `knip`, `jscpd`, Vitest, and diff coverage.
