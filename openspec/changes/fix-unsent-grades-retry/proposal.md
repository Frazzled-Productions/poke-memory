## Why

Two edge cases from the account-switch work (#2476) could strand unsent grades (#2479):

1. When `restoreUserData` could not write a key (such as `KEY_PENDING_GRADE_QUEUE` or `KEY_REVIEW_SESSION` under quota pressure, or an IndexedDB `KEY_PENDING_GRADE_QUEUE` put failure), the archive stayed behind, nothing ever retried restoring it on a later load for that account, and the next `archiveUserData` call overwrote the leftover archive and destroyed those unsent grades.
2. On `pagehide`, `useSyncOnUnload` called `clearPendingQueue()` as soon as `navigator.sendBeacon` returned `true`. Because `sendBeacon` cannot observe a 401, 403 (`wrong_user`), or 502 server refusal, refused grades stayed only in the local session and were not retried until each card was graded again.

## What Changes

- `lib/storage/archiveMerge.ts`: new pure core module (`isArchiveBlob`, `isCardFurtherOn`, `mergePendingQueueCards`, `mergeArchiveValue`, `mergeArchiveBlobs`, `extractAheadArchivedCards`, `selectUnsentPendingCards`) for monotonic archive merging and cloud-row pending-queue reconciliation.
- `lib/storage/userArchive.ts`: track IndexedDB `KEY_PENDING_GRADE_QUEUE` failures as incomplete in `restoreUserData`; add `retryPendingArchiveRestore` to merge leftover archived keys safely into live device state (queuing ahead-of-device archived cards and shrinking or dropping the archive); merge any existing leftover archive in `archiveUserData` before writing a new snapshot.
- `lib/sync/guardAccountSwitch.ts`: invoke `retryPendingArchiveRestore(incomingUserId)` on the same-owner fast path without acquiring Web Locks.
- `lib/sync/persistence.ts` and `lib/sync/useSyncOnUnload.ts`: add `savePendingQueue(queue, { mirrorIdb })` and `clearPendingQueueIdbMirror()`. On `pagehide` when `sendBeacon` accepts the payload, keep the localStorage pending queue intact and clear only the IndexedDB mirror (preventing duplicate Background Sync pushes); when `sendBeacon` rejects, write the full IndexedDB mirror and register Background Sync.
- `lib/sync/pullAndMerge.ts`: reconcile any non-empty persisted pending-grade queue against freshly pulled cloud rows after merging (when not `superuserPaused` or stale): prune cards already confirmed in cloud with zero pushes, and push remaining unconfirmed cards best-effort (honouring `structuralSyncError`, held grades, and pull-before-push).
- `lib/sync/unsentGradesRetry.invariant.test.ts`, `lib/sync/guardAccountSwitch.test.ts`, `components/sync/useSyncOnUnload.test.tsx`: failing-first regression tests, 250-seed property/invariant suites for `mergeArchiveBlobs` and `selectUnsentPendingCards`, and updated unload tests.

## Capabilities

### Modified Capabilities

- `local-data-and-backup`: retry partially restored archives safely on subsequent loads, treat IndexedDB queue write failures as incomplete, and preserve leftover archives across subsequent switches.
- `cloud-sync`: retain the localStorage pending queue after `pagehide` `sendBeacon` acceptance (clearing only the IndexedDB mirror) and reconcile/drain unconfirmed pending cards after `pullAndMerge`.

## Also touches

- Review and quiz screens (home): no UI change, because both fixes live in storage and background sync modules.
- Pokédex: no change, because Pokédex does not touch account archives or unload sync.
- Pasture: no change, because Pasture does not touch account archives or unload sync.
- Stats: no change, except a cleared `lastPushFailed` banner once `pullAndMerge` confirms or delivers all queued grades.
- Journey: no change, because Journey does not touch account archives or unload sync.
- Settings: no change, because Settings UI is untouched.
- What's new: no change, because release notes are assembled from the changelog fragment.
- Guest mode (localStorage): no change, because guests have no account archive or cloud unload sync.
- Cloud sync and database migrations (D1/Supabase, both projects): no schema or migration change; `pullAndMerge` reconciles and drains the local pending queue after pulling cloud rows, and `useSyncOnUnload` retains the localStorage queue on `pagehide`.
- Superuser mode and QA-seed scenarios: `pullAndMerge` skips pending-queue reconciliation pushes whenever `superuserPaused` is true.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no change, because no user-visible copy is added or modified.
- Push notifications and the service worker (offline): `clearPendingQueueIdbMirror()` keeps Background Sync from duplicating accepted `pagehide` beacons while preserving SW replay when `sendBeacon` rejects.
- Sign-in: `guardAccountSwitch` retries any leftover partial archive on the same-owner path without acquiring Web Locks.
- Privacy notice and sub-processors: no change, because no new data leaves the device and no sub-processor changes.
- Accessibility (keyboard, screen reader, reduced motion): no change, because no DOM or UI changes.
- README screenshots: no change, because no visual surface changes.
- Changelog fragments and the release: adds one `fixed` fragment in `changelog.d/unreleased/2479-unsent-grades-retry.md`.
- CI and GitHub Actions: no change, because no workflow file changes.

## Out of scope

- Any new user-facing copy, banners, or UI chrome (issues needing copy live in #2477).
- Changing `/api/sync` response semantics or adding server-side beacon receipts.

## Owner decisions

- 31 December 2026: Zero Known Bugs Policy and Anti-Feature-Slop Guardrails (Fraser) - fix confirmed data-trust bug #2479 on a fresh Draft `[Fixer]` PR targeting `qa` with pure-core invariant tests and zero unsolicited UI changes.

## Removes

Nothing, because all existing archive and sync contracts remain intact while closing the two unretried-grade gaps.

## Clarifications

None needed on 31 December 2026: issue #2479 specifies both failure modes directly and requires no new wording.
