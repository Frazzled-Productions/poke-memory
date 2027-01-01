## 1. Implementation

- [x] 1.1 Extract `RESET_IDB_KEYS` and pure `shouldClearLocalStorageKey` in `lib/storage/reset.ts`.
- [x] 1.2 Run atomic `idbTryDelete(RESET_IDB_KEYS)` before clearing `localStorage`/ownership in `clearLocalProgress`, reconnect on success, and throw on double failure while preserving ownership and propagating failure in `resetAllProgressEverywhere`, `deleteAccountEverywhere`, `pullAndMerge`, `app/settings/page.tsx`, and `app/error.tsx`.

## 2. Verification

- [x] 2.1 Add red-before-green regression tests in `lib/storage/reset.test.ts` covering prior `put`, `get`, and async `open` failures, transient `delete` failure retry, missing `indexedDB`, and both deletion attempts failing followed by reload (plus caller tests in `pullAndMerge.test.ts`, `app/error.test.tsx`, and `app/settings/page.test.tsx`).
- [x] 2.2 Add 100-seed deterministic fault-injection invariant tests in `lib/storage/reset.invariant.test.ts` and kill 2 local mutations.
- [x] 2.3 Run `openspec validate fix-reset-progress-idb-recovery --strict`, `npm run lint`, `npm run typecheck`, `gitleaks`, Knip, `jscpd`, Vitest, and diff coverage (100%).
