## MODIFIED Requirements

### Requirement: Per-card merge rule (baseline)

`mergeCloudIntoLocalSilent` SHALL match on `(card_type, subject_key, locale)`. Any card whose key
appears in `protectedKeys` SHALL keep its local state. Otherwise, with no `lastPullAt`, a card takes
the cloud only when both `lastReview` and `firstSeen` are null. With `lastPullAt`, it SHALL keep
local when `lastReview >= lastPullAt.slice(0, 10)`, take the cloud when `updated_at` is absent or
later than `lastPullAt`, and keep local otherwise. Unmatched local cards stay unchanged.

#### Scenario: First pull, device has progress

- **WHEN** `lastPullAt` is null and the local card has a `lastReview`
- **THEN** the local card is kept over the cloud row

#### Scenario: Another device graded the card since the last pull

- **WHEN** the local `lastReview` is before the pull date, the card is not in `protectedKeys`, and the cloud `updated_at` is later than `lastPullAt`
- **THEN** the card takes the cloud state, keeping in-memory fields such as `learningStep`

#### Scenario: Graded on the pull date on this device

- **WHEN** the local `lastReview` equals the date of `lastPullAt`, whatever the cloud row says
- **THEN** the local card is kept

#### Scenario: Graded locally while a pull is in flight under clock skew or in-step learning

- **WHEN** a card's key is in `protectedKeys` because its review state changed locally during the pull, even if its `lastReview` is earlier than `lastPullAt.slice(0, 10)` or still null (in-step) and the cloud row has a newer `updated_at`
- **THEN** the local card is kept and untouched cards still merge cloud updates normally

#### Scenario: Timestamp comparison

- **WHEN** `updated_at` is compared with `lastPullAt`
- **THEN** they are compared as instants via `isLaterInstant`, and "The pull cursor" covers a row skipped here

Source: `lib/sync/cloud.ts` (`findInFlightGradedKeys`, `mergeCloudIntoLocalSilent`), `lib/sync/cloud.test.ts`, `lib/sync/sync.invariant.test.ts`.

## ADDED Requirements

### Requirement: Pull merges against a fresh session inside an atomic write

After all pull awaits complete, `pullAndMerge` SHALL re-read the local session, merge cloud rows,
and save inside one serialised `mergeSessionAtomic` transaction (shared with `saveSession` and
`replaceSession`). On an IndexedDB-capable browser, a failed transactional read or commit SHALL
abort without disabling IndexedDB, writing stale `localStorage`, or advancing cursors. A throwing
`merge` callback SHALL abort the transaction and propagate without retrying on different data.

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

Source: `lib/idb/db.ts` (`idbUpdateKey`), `lib/review/persistence.ts` (`mergeSessionAtomic`, `saveSession`, `replaceSession`), `lib/sync/pullAndMerge.ts`, `lib/sync/pullAndMerge.inflight.test.ts`, `lib/review/persistence.test.ts`.
