## 1. Failing regression tests

- [x] 1.1 Write failing-first regression tests in `lib/sync/unsentGradesRetry.invariant.test.ts` proving that on `origin/qa`, a partly restored archive is never retried on next load, switching out overwrites leftover archived grades, IDB pending-queue restore failure silently returns `true`, and `pullAndMerge` never retries or prunes unconfirmed queued grades; confirmed 6/6 failed red before the fix.

## 2. Pure core merge and reconciliation, archive retry, and beacon queue retention

- [x] 2.1 Add pure core module `lib/storage/archiveMerge.ts` (`isArchiveBlob`, `isCardFurtherOn`, `mergePendingQueueCards`, `mergeArchiveValue`, `mergeArchiveBlobs`, `extractAheadArchivedCards`, `selectUnsentPendingCards`); verified by 250-seed property/invariant tests in `lib/sync/unsentGradesRetry.invariant.test.ts`.
- [x] 2.2 Update `lib/storage/userArchive.ts` and `lib/sync/guardAccountSwitch.ts` to mark IDB queue failures incomplete, retry leftover partial archives monotonically on same-owner loads (without Web Locks), and merge leftover archives inside `archiveUserData`; verified by `lib/sync/unsentGradesRetry.invariant.test.ts`, `lib/storage/userArchive.test.ts`, `lib/sync/guardAccountSwitch.test.ts`, and `components/auth/accountSwitch.test.tsx`.
- [x] 2.3 Update `lib/sync/persistence.ts`, `lib/sync/useSyncOnUnload.ts`, and `lib/sync/pullAndMerge.ts` so `pagehide` keeps the localStorage queue (clearing only the IDB mirror when queued) and `pullAndMerge` prunes confirmed cards with zero pushes and retries unconfirmed cards best-effort; verified by `components/sync/useSyncOnUnload.test.tsx` and `lib/sync/unsentGradesRetry.invariant.test.ts`.

## 3. Mutation checks, OpenSpec, changelog, and verification

- [x] 3.1 Kill local mutants and revert cleanly: (a) dropping `mergeArchiveBlobs` in `userArchive.ts`, (b) calling `clearPendingQueue()` on `pagehide` in `useSyncOnUnload.ts`, (c) bypassing `sameCardRevision` in `acknowledgePendingQueueCards` (killed by concurrent same-day lapse regrade test), (d) dropping the `read-failed` guard in `retryPendingArchiveRestore` (killed by IDB archive read-error test), (e) weakening `isCardStateShaped` to accept malformed state objects (killed by malformed-state test), (f) dropping `flushRevisionRef` in `useSyncOnUnload.ts` (killed by older visibilitychange vs refused pagehide test), and (g) dropping the post-probe ownership recheck in `guardAccountSwitch.ts` (killed by mid-probe switch test); run `openspec validate fix-unsent-grades-retry --strict`.
- [x] 3.2 Add changelog fragment `changelog.d/unreleased/2479-unsent-grades-retry.md` (`kind: fixed`) and run `openspec validate fix-unsent-grades-retry --strict`.
- [x] 3.3 Run `npm run lint`, `npm run typecheck`, targeted Vitest suites, diff coverage check (100.00%), Knip, jscpd, and `gitleaks`.
