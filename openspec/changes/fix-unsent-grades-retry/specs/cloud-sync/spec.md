## MODIFIED Requirements

### Requirement: Unload safety net (baseline)

On hide, when unsynced cards exist and no earlier hide push is running, the hook SHALL persist them and
POST to `/api/sync` with `fetch` keepalive, clearing the queue on 2xx. On `pagehide`, which that running
push never blocks, it SHALL commit the hold, persist the localStorage queue, and call `sendBeacon`; when
queued it SHALL clear only the IndexedDB mirror, keeping the localStorage queue until a later pull or
drain confirms delivery.

#### Scenario: Beacon accepted, server fails

- **WHEN** the browser queues the beacon and the route later answers 401, 403, or 502
- **THEN** only the IndexedDB mirror is cleared and the localStorage pending queue stays intact so a later pull or drain retries those grades

#### Scenario: Beacon rejected by browser

- **WHEN** `pagehide` runs and `navigator.sendBeacon` returns `false`
- **THEN** `lastPushFailed` is set, the full queue is mirrored to IndexedDB, and Background Sync is registered

#### Scenario: Offline on hide

- **WHEN** the keepalive `fetch` throws
- **THEN** `lastPushFailed` is set and Background Sync is registered

#### Scenario: Keepalive push succeeds

- **WHEN** the `fetch` answers 2xx
- **THEN** the persisted queue and the failure are cleared

#### Scenario: Keepalive push answers 409

- **WHEN** the `fetch` answers 409 with a structural code
- **THEN** the code is recorded, as well as `lastPushFailed` and `failedCardCount`, and Background Sync is registered

Source: `lib/sync/useSyncOnUnload.ts`, `lib/sync/persistence.ts`, `components/sync/useSyncOnUnload.test.tsx`.

## ADDED Requirements

### Requirement: Pending grades are reconciled against cloud rows on pull

After pulling and merging cloud rows, `pullAndMerge` SHALL reconcile any non-empty persisted pending-grade
queue against `cloudRows` via `selectUnsentPendingCards` when neither `superuserPaused` nor `pageIsStale`
is active. Remaining unconfirmed cards SHALL be pushed best-effort unless `structuralSyncError` is active,
and the live queue SHALL be re-read under the owner guard so only exact acknowledged revisions are removed
via `acknowledgePendingQueueCards`.

#### Scenario: Refused beacon retried on next pull

- **WHEN** a queued card at reps 5 survived a refused `pagehide` beacon and `pullAndMerge` pulls cloud rows showing reps 4
- **THEN** `pullAndMerge` pushes the card, clears the pending queue on success, and clears `lastPushFailed` if it was set

#### Scenario: Accepted beacon pruned with zero pushes

- **WHEN** a queued card at reps 5 survived an accepted `pagehide` beacon and `pullAndMerge` pulls cloud rows already showing reps 5
- **THEN** `pullAndMerge` clears the pending queue without calling `pushSingleCard`

#### Scenario: Superuser write-guard or structural error active

- **WHEN** `superuserPaused` is true or `structuralSyncError` is non-null during `pullAndMerge`
- **THEN** no queued cards are pushed (with confirmed cards still slimmed under `structuralSyncError`)

#### Scenario: Concurrent enqueue or regrade during pending push

- **WHEN** a new card is enqueued or a queued card is re-graded (including a same-day lapse with lower `scheduledDays`) while `pullAndMerge` is awaiting `pushSingleCard`
- **THEN** only the exact acknowledged revisions are removed from the freshly re-read live queue under the owner guard, preserving newly enqueued cards, newer revisions, failed cards, and another account's queue if ownership changed

#### Scenario: Seeded pending-queue reconciliation invariants

- **WHEN** 250 deterministic seeded queues and cloud row sets are reconciled via `selectUnsentPendingCards`
- **THEN** every sync-safe non-held card ahead of cloud appears once in `remaining`, and confirmed, in-step, and held cards are never included

Source: `lib/storage/archiveMerge.ts` (`selectUnsentPendingCards`, `acknowledgePendingQueueCards`), `lib/sync/pullAndMerge.ts`, `lib/sync/unsentGradesRetry.invariant.test.ts`.
