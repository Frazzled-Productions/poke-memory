## ADDED Requirements

### Requirement: One-time upgrade sweep clears an orphaned IndexedDB pending-grade queue

`sweepOrphanedPendingQueueOnce` SHALL run at most once per device, gated atomically by
`pending_queue_sweep_v1`. Inside its readwrite transaction right before deletion, it SHALL revalidate
ownership (aborting without stamping on switch or owner change) and re-read `KEY_PENDING_GRADE_QUEUE` in
`localStorage`, deleting the IndexedDB copy when absent, `[]`, or malformed and preserving a valid live
queue. Concurrent calls SHALL emit zero unhandled rejections and errors SHALL keep IndexedDB enabled.

#### Scenario: Orphaned queue from pre-#2366 reset or account deletion
- **WHEN** `sweepOrphanedPendingQueueOnce` runs with a leftover IndexedDB pending-grade queue and no `localStorage` queue (or `[]` / malformed JSON)
- **THEN** the IndexedDB queue is deleted, `pending_queue_sweep_v1` is set, and subsequent loads are no-ops

#### Scenario: Live offline queue present or mirrored mid-sweep
- **WHEN** `localStorage` holds a valid non-empty pending-grade queue (including one mirrored while the sweep was awaiting IndexedDB)
- **THEN** the IndexedDB mirror is preserved and `pending_queue_sweep_v1` is set

#### Scenario: Ownership changes or account switch starts mid-sweep
- **WHEN** `storedOwner` changes or an account switch marker appears while the sweep is awaiting IndexedDB
- **THEN** the transaction aborts without deleting the queue or stamping `pending_queue_sweep_v1`

#### Scenario: Concurrent upgrade tabs
- **WHEN** multiple callers invoke `sweepOrphanedPendingQueueOnce` simultaneously
- **THEN** at most one transaction commits the sweep, losing transactions abort cleanly, and zero unhandled rejections occur

#### Scenario: Transaction write rejects and aborts sibling write
- **WHEN** stamping `pending_queue_sweep_v1` rejects asynchronously and aborts the queued `KEY_PENDING_GRADE_QUEUE` deletion (or deletion throws synchronously after stamping is queued)
- **THEN** both write promises are already observed so zero unhandled rejections occur, IndexedDB stays enabled, and a later healthy load still sweeps cleanly

## MODIFIED Requirements

### Requirement: A confirmed account switch archives, clears and restores (baseline)

`guardAccountSwitch` SHALL do nothing when the incoming user is the owner. When no owner is recorded it SHALL
clear any orphaned IndexedDB pending-grade queue (refusing sign-in if that fails) while leaving guest data
untouched. For a different user it SHALL archive the outgoing user, delete the IndexedDB pending queue,
session and grade log, wipe per-user localStorage keys, write fresh sync status, and restore any archive of
the incoming user. Device-level keys SHALL stay.

#### Scenario: Guest then sign-in
- **WHEN** a guest signs in and no owner is recorded
- **THEN** guest progress and settings stay untouched while any orphaned IndexedDB pending-grade queue is cleared

#### Scenario: Different user signs in
- **WHEN** user B signs in over user A's local data
- **THEN** A's data is in A's archive and the IndexedDB session and grade log are gone before B's archive is restored

#### Scenario: One read or delete fails
- **WHEN** a single IndexedDB read or delete fails during the switch
- **THEN** A's cards are still archived and still deleted
