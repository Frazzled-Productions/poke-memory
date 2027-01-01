## 1. Failing regression and invariant tests

- [x] 1.1 Write failing-first regression tests in `lib/sync/pullAndMerge.inflight.test.ts` covering warm pulls, zero-row incremental pulls, cold-load pulls (no spurious `SYNC_PULL_APPLIED_EVENT`), clock-skewed and in-step grades, tombstone full re-fetch grades, and a 40-iteration deterministic seeded interleaving suite; confirmed all 6 failed red against `origin/qa`.
- [x] 1.2 Add unit and integration tests for `mergeSessionAtomic` in `lib/review/persistence.test.ts` and `lib/sync/pullAndMerge.inflight.test.ts` covering same-tick `saveSession` serialisation, `unseen` refusal, unreadable-IDB localStorage fallback, abort on transactional IDB read failure after an IDB-only grade (with no stale localStorage write, no cursor advance, and next-pull recovery), throwing merge callback propagation without retry on different data, no-IDB fallback, `pageIsStale()` abort, and SSR guard; confirmed all 4 new failure-path tests failed red before the fix.
- [x] 1.3 Add a 500-iteration deterministic seeded property test for `findInFlightGradedKeys` and `mergeCloudIntoLocalSilent(..., protectedKeys)` in `lib/sync/sync.invariant.test.ts`.

## 2. Atomic fresh-session merge and in-flight grade protection

- [x] 2.1 Implement `enqueueSessionMutation` and `mergeSessionAtomic` in `lib/review/persistence.ts` sharing in-tab serialisation with `saveSession` and `replaceSession` and preserving all `pageIsStale()`, `unseen`, and unreadable-IDB fallback guards; verified by `lib/review/persistence.test.ts`, `components/sync/replaceLocalFlows.test.tsx`, and `components/auth/accountSwitch.test.tsx`.
- [x] 2.2 Implement `findInFlightGradedKeys` and optional `protectedKeys` handling in `mergeCloudIntoLocalSilent` (`lib/sync/cloud.ts`); verified by `lib/sync/cloud.test.ts` and `lib/sync/sync.invariant.test.ts`.
- [x] 2.3 Update `pullAndMerge` (`lib/sync/pullAndMerge.ts`) to capture `baselineSession` (reset on tombstone) and merge/save atomically after all awaits via `mergeSessionAtomic` and `findInFlightGradedKeys`; update mocks in `lib/sync/pullAndMerge.test.ts` and `lib/sync/pullAndMerge.favourite.test.ts` and update `docs/sync.md`.

## 3. Mutation checks, OpenSpec validation, changelog, and build gates

- [x] 3.1 Kill local mutations and revert cleanly: (a) merging against `baselineSession` instead of `freshLocal` inside `mergeSessionAtomic`, (b) disabling the `protectedKeys?.has(key)` guard in `mergeCloudIntoLocalSilent`, (c) swallowing `mergeThrew` in `mergeSessionAtomic` (killed by `lib/review/persistence.test.ts`), and (d) falling back to `loadSessionLS()` in `mergeSessionAtomic`'s catch block instead of aborting (killed by 3 tests across `lib/review/persistence.test.ts` and `lib/sync/pullAndMerge.inflight.test.ts`).
- [x] 3.2 Add changelog fragment `changelog.d/unreleased/2481-grade-during-pull.md` (`kind: fixed`).
- [x] 3.3 Run `openspec validate fix-grade-during-pull-2481 --strict`, `npm run lint`, `npm run typecheck`, Vitest (node + affected jsdom), coverage + `npm run test:diff-coverage`, and confirm zero added em dashes.
