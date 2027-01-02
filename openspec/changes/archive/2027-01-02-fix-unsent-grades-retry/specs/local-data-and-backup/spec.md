## MODIFIED Requirements

### Requirement: Restoring an archive consumes it (baseline)

`restoreUserData` SHALL read localStorage then IndexedDB, ignore malformed blobs, and mark IndexedDB
pending-queue write failures incomplete. `guardAccountSwitch` SHALL drop completed archives and
serialise hinted retries with switches via `whenNoSwitch`, merging keys atomically with ownership
rechecks and fail-closed read errors. `archiveUserData` SHALL check IndexedDB before replacement
even without a hint and abort on read errors.

#### Scenario: Returning user

- **WHEN** a user with an archive signs back in
- **THEN** their keys are restored, the archive is gone and subscribers are told

#### Scenario: A key does not fit

- **WHEN** one key cannot be written during restore, storage later frees up, and `guardAccountSwitch` runs on the next load for that owner
- **THEN** the other keys are restored, the archive stays, and the next load merges the un-restored keys cleanly and drops the archive

#### Scenario: Wrong version tag

- **WHEN** the blob's `v` is not 1
- **THEN** a warning is logged and the blob stays where it is

#### Scenario: Switching out before a partial restore is retried

- **WHEN** a partial restore left `KEY_PENDING_GRADE_QUEUE` in the archive and the account switches out again after grading another card
- **THEN** `archiveUserData` merges the leftover archive into the new snapshot so both unsent cards are preserved

#### Scenario: Retrying a leftover archived session over newer grades

- **WHEN** a leftover archive holds an older copy of card 1 and an unsent copy of card 7 while the device already holds a newer copy of card 1
- **THEN** `retryPendingArchiveRestore` keeps the newer card 1, restores card 7, queues card 7 in `KEY_PENDING_GRADE_QUEUE`, and drops the archive

#### Scenario: IndexedDB pending-queue write fails on restore

- **WHEN** `idbTryPut` fails for `KEY_PENDING_GRADE_QUEUE` during `restoreUserData`
- **THEN** `restoreUserData` returns `false` so the archive is retained for retry

#### Scenario: Account switches A to B during a hinted archive retry

- **WHEN** user A's hinted archive retry is paused after reading the archive or inside `idbTryUpdate` and another tab switches ownership to user B
- **THEN** `guardAccountSwitch` serialises hinted retries with `whenNoSwitch`, `retryPendingArchiveRestore` aborts without writing or queuing A's grades under B, and A's archive stays intact

#### Scenario: IndexedDB read fails during archive retry or archive replacement

- **WHEN** reading an IndexedDB archive or live key fails during `retryPendingArchiveRestore` or `archiveUserData` (including when quota prevented saving `archiveRestorePending`)
- **THEN** the operation fails closed without clearing `archiveRestorePending`, overwriting newer grades, or replacing an unreadable leftover archive

#### Scenario: Malformed card state objects in archived queue or session

- **WHEN** `mergeArchiveValue` or `extractAheadArchivedCards` encounters a card whose `state` is `{}` or has non-numeric `reps`/`lapses` or invalid non-ISO `lastReview`/`firstSeen`/`dueDate`, or when an archived monotonic key is `"{}"` with no live value present
- **THEN** the malformed entry is rejected before early return and comparison so it never returns `"{}"` verbatim, never beats a valid unreviewed card, and never enters the pending queue

#### Scenario: IndexedDB-only archive survives exhausted localStorage across reload

- **WHEN** an IndexedDB-only archive fails to restore because exhausted `localStorage` rejects both the pending-queue write and the `archiveRestorePending` hint write, and `guardAccountSwitch` runs on the next reload
- **THEN** `hasPendingArchive` detects the archive directly in IndexedDB independent of `localStorage`, retries and restores the queue and session, and drops the archive

#### Scenario: IDB-only pending row and ahead session card reconciled before archive deletion

- **WHEN** a leftover archive holds pending row A only in IndexedDB and an ahead session card B in `KEY_REVIEW_SESSION`, or an initial-switch archive holds row A in IndexedDB and row B in `localStorage` `KEY_PENDING_GRADE_QUEUE`
- **THEN** both row A and row B are reconciled into both `localStorage` and IndexedDB pending queues before `dropArchive` runs (retaining the archive if either write fails), so both survive reload and push to cloud

#### Scenario: Seeded archive merge invariants

- **WHEN** 250 deterministic seeded archive pairs are merged via `mergeArchiveBlobs`
- **THEN** no reviewed card, streak date, or grade-log entry from either side is lost or regressed, and existing current scalar settings are preserved

Source: `lib/idb/db.ts` (`idbTryUpdate`), `lib/storage/archiveMerge.ts`, `lib/storage/userArchive.ts`, `lib/sync/guardAccountSwitch.ts`, `lib/storage/userArchive.test.ts`, `lib/sync/unsentGradesRetry.invariant.test.ts`.
