## 1. Implementation

- [x] 1.1 Add `PENDING_QUEUE_SWEEP_FLAG_KEY`, pure `shouldDeleteOrphanedQueue` (validating every required `ReviewState` field including finite `stability`/`difficulty` and calendar-valid ISO dates so absent, `[]`, malformed JSON, missing required fields, and invalid dates are treated as orphaned), and atomic `sweepOrphanedPendingQueueOnce` (revalidating ownership and `localStorage` queue state inside the transaction before deletion and explicitly aborting `tx` on synchronous `store.delete` throw) in `lib/idb/db.ts`.
- [x] 1.2 Call `sweepOrphanedPendingQueueOnce()` alongside `migrateFromLocalStorage()` in `components/IdbMigration.tsx`.
- [x] 1.3 Clear any orphaned IndexedDB pending-grade queue (failing closed on error) on the `ownerUserId === null` branch in `lib/sync/guardAccountSwitch.ts`.

## 2. Verification

- [x] 2.1 Add red-before-green regression tests in `lib/sync/guardAccountSwitch.test.ts` and `components/auth/accountSwitch.test.tsx`, plus a mount test in `components/IdbMigration.test.tsx`.
- [x] 2.2 Add 100-seed concurrency/idempotency invariant tests in `lib/idb/pendingQueueSweep.invariant.test.ts` and kill 2 local mutations.
- [x] 2.3 Run `openspec validate fix-clear-leftover-grade-queue --strict`, `npm run lint`, `npm run typecheck`, `gitleaks`, Knip, `jscpd`, Vitest, and diff coverage (100%).
