## Why

Devices that ran Reset all progress or Delete account on a pre-#2366 release kept an orphaned IndexedDB copy of `KEY_PENDING_GRADE_QUEUE`. When another user subsequently signed in on that device after Delete account (`ownerUserId === null`), `guardAccountSwitch` returned early without clearing the IndexedDB queue, allowing Background Sync to replay the deleted account's rows under the new user's session cookie (#2373). Similarly, a signed-in user who ran Reset all progress on a pre-#2366 release retained the orphaned IndexedDB queue until their next wipe or grade.

## What Changes

- Add an idempotent one-time upgrade sweep `sweepOrphanedPendingQueueOnce()` (with pure decision predicate `shouldDeleteOrphanedQueue` and atomic `PENDING_QUEUE_SWEEP_FLAG_KEY` flag) in `lib/idb/db.ts`, invoked on mount from `components/IdbMigration.tsx`. Inside the readwrite transaction immediately before deletion, it revalidates device ownership (aborting without stamping on switch or owner change) and re-reads `localStorage`, treating absent, empty (`[]`), or malformed mirrors as orphaned while preserving valid non-empty live queues and handling concurrent multi-tab aborts with zero unhandled rejections.
- Harden `guardAccountSwitch` (`lib/sync/guardAccountSwitch.ts`) so that when `ownerUserId === null`, it clears any orphaned IndexedDB pending-grade queue via `clearIdbPendingQueue()` before recording the new owner (failing closed if the clear fails), while leaving guest session, grade log, streak, and settings data untouched.
- Add red-before-green regression tests in `lib/sync/guardAccountSwitch.test.ts` and `components/auth/accountSwitch.test.tsx`, a mount test in `components/IdbMigration.test.tsx`, and a 100-seed concurrency/idempotency invariant suite in `lib/idb/pendingQueueSweep.invariant.test.ts`.

## Capabilities

### Modified Capabilities

- `accounts-and-auth`: Update `The account guard isolates local data between accounts (baseline, current behaviour)` so a null-owner sign-in clears any orphaned IndexedDB pending-grade queue and fails closed if clearing fails.
- `cloud-sync`: Update `Switching account on a device (baseline)` to reflect null-owner orphaned-queue clearing.
- `local-data-and-backup`: Update `A confirmed account switch archives, clears and restores (baseline)` and add the one-time orphaned IndexedDB pending-grade queue upgrade sweep requirement.

## Impact

- `lib/idb/db.ts`, `components/IdbMigration.tsx`, `lib/sync/guardAccountSwitch.ts`
- `lib/idb/pendingQueueSweep.invariant.test.ts`, `components/IdbMigration.test.tsx`, `lib/sync/guardAccountSwitch.test.ts`, `components/auth/accountSwitch.test.tsx`
