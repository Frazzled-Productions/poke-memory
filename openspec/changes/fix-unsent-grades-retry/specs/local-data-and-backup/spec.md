## MODIFIED Requirements

### Requirement: Restoring an archive consumes it (baseline)

`restoreUserData` SHALL look in localStorage, then IndexedDB, ignore malformed blobs, write each key
(marking IndexedDB pending-queue write failures incomplete), and notify subscribers. `guardAccountSwitch`
SHALL drop the archive once complete and SHALL retry any leftover archive on later same-owner loads by
merging keys monotonically. `archiveUserData` SHALL merge any leftover archive into a new snapshot.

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

#### Scenario: Seeded archive merge invariants

- **WHEN** 250 deterministic seeded archive pairs are merged via `mergeArchiveBlobs`
- **THEN** no reviewed card, streak date, or grade-log entry from either side is lost or regressed, and existing current scalar settings are preserved

Source: `lib/storage/archiveMerge.ts`, `lib/storage/userArchive.ts`, `lib/sync/guardAccountSwitch.ts`, `lib/storage/userArchive.test.ts`, `lib/sync/unsentGradesRetry.invariant.test.ts`.
