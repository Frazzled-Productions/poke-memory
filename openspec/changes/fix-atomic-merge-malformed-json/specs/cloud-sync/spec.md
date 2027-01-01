## MODIFIED Requirements

### Requirement: Pull merges against a fresh session inside an atomic write

After all pull awaits complete, `pullAndMerge` SHALL re-read the local session, merge cloud rows,
and save inside one serialised `mergeSessionAtomic` transaction (shared with `saveSession` and
`replaceSession`). On an IndexedDB-capable browser, a failed open, read, or commit, or any present
malformed or non-string session record, SHALL abort without disabling IndexedDB, overwriting
storage, or advancing cursors. A throwing `merge` callback SHALL propagate without retrying.

#### Scenario: Local grade saved while a warm pull is in flight

- **WHEN** a signed-in player grades a card while `pullAndMerge` is awaiting cloud responses and another untouched card has a newer cloud row
- **THEN** the graded card keeps its post-grade state on the device and the untouched card receives its cloud update

#### Scenario: Local grade saved while a cold-load pull is in flight

- **WHEN** `pullAndMerge` starts with no saved session, the player grades a card before the pull resolves, and the cloud returns progress for other cards
- **THEN** the locally graded card is preserved, other pristine cards receive cloud progress, and `SYNC_PULL_APPLIED_EVENT` is not dispatched

#### Scenario: Post-reset local grade saved during tombstone full re-fetch

- **WHEN** `pullAndMerge` detects a newer cloud `last_reset_at`, clears local progress, and launches a full `pullSession` re-fetch during which the player saves a new grade
- **THEN** the post-reset local grade is preserved alongside post-reset cloud rows

#### Scenario: Concurrent saveSession and pullAndMerge commit on the same tick

- **WHEN** `saveSession` and `mergeSessionAtomic` are called concurrently in the same tab
- **THEN** the in-tab mutation queue and IndexedDB `readwrite` transaction serialise them so the saved grade is never lost

#### Scenario: Account switches while a pull is in flight

- **WHEN** another tab switches the device owner while `pullAndMerge` is waiting on the cloud
- **THEN** `mergeSessionAtomic` aborts without writing and `pullAndMerge` returns `"error"` leaving the new owner intact

#### Scenario: Superuser flag on during an in-flight grade

- **WHEN** `pullAndMerge` runs with `superuserPaused` true while a local grade is saved
- **THEN** the local grade is preserved during the atomic merge and no cloud write is sent

#### Scenario: Transactional IndexedDB read fails after an IDB-only grade

- **WHEN** an incremental `pullAndMerge` reads a baseline session, the player saves an IDB-only grade while `localStorage` is empty, and the subsequent transactional IndexedDB read inside `mergeSessionAtomic` fails
- **THEN** `mergeSessionAtomic` aborts without disabling IndexedDB or writing stale `localStorage`, `pullAndMerge` returns `"error"` without advancing `lastPullAt`, the existing cards and IDB-only grade remain intact, and the next pull recovers cleanly

#### Scenario: Merge callback throws inside mergeSessionAtomic

- **WHEN** the synchronous `merge` callback passed to `mergeSessionAtomic` throws an error
- **THEN** the `readwrite` transaction aborts, the original error propagates without retrying `merge` on different data, IndexedDB stays enabled, `localStorage` is not written, and subsequent queued mutations continue normally

#### Scenario: Malformed session JSON, stored undefined, non-string IDB record, or throwing localStorage read during incremental pull

- **WHEN** IndexedDB contains malformed JSON, an invalid session schema, or a present non-string record (including stored `undefined`, with the session key enabled or disabled via `idbTurnOff`), or `localStorage.getItem` returns malformed JSON or throws (even on a one-shot first read) when `mergeSessionAtomic` or `readSession` runs during an incremental `pullAndMerge`
- **THEN** `idbTryGet` distinguishes key absence from corruption, `lookAtSession` and `mergeSessionAtomic` fail closed without invoking `merge` or writing fallback `localStorage`, `pullAndMerge` returns `"error"`, and both the stored record and `lastPullAt` cursor are preserved

#### Scenario: Actual IndexedDB open rejection during incremental pull

- **WHEN** an actual `indexedDB.open` request rejects inside `openAppDb()` when `mergeSessionAtomic` runs after an IDB-only grade
- **THEN** `idbTryUpdateKey` restores `idbAvailable`, `mergeSessionAtomic` aborts without writing `localStorage`, `pullAndMerge` returns `"error"` without advancing `lastPullAt`, existing IDB progress remains readable, and the next pull recovers cleanly

#### Scenario: Corrupt IDB record stops account-switch archiving before deleting originals

- **WHEN** `guardAccountSwitch` runs for a different user while an archived IndexedDB key holds a present non-string record (including stored `undefined`)
- **THEN** `idbTryGet` reports `"corrupt"`, `archiveUserData` returns `false` without creating an incomplete archive, and `guardAccountSwitch` returns `false` leaving device ownership unchanged and deleting zero records

Source: `lib/idb/db.ts` (`idbUpdateKey`, `idbTryUpdateKey`, `idbTryGet`), `lib/review/persistence.ts` (`mergeSessionAtomic`, `saveSession`, `replaceSession`, `readSession`), `lib/storage/userArchive.ts` (`archiveUserData`), `lib/sync/pullAndMerge.ts`, `lib/sync/pullAndMerge.inflight.test.ts`, `lib/review/persistence.test.ts`, `lib/sync/guardAccountSwitch.test.ts`.
