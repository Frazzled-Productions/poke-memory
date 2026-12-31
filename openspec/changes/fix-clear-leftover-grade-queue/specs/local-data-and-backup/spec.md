## ADDED Requirements

### Requirement: One-time upgrade sweep clears an orphaned IndexedDB pending-grade queue

On upgrade, `sweepOrphanedPendingQueueOnce` SHALL run at most once per device (gated atomically by
`pending_queue_sweep_v1` in IndexedDB). When `localStorage` holds no live `KEY_PENDING_GRADE_QUEUE`, it
SHALL delete the orphaned IndexedDB copy in the same readwrite transaction; when a live `localStorage` queue
exists, it SHALL preserve the IndexedDB mirror and stamp the flag. Concurrent calls SHALL emit zero unhandled
rejections, and errors SHALL leave IndexedDB enabled.

#### Scenario: Orphaned queue from pre-#2366 reset or account deletion
- **WHEN** `sweepOrphanedPendingQueueOnce` runs with a leftover IndexedDB pending-grade queue and no `localStorage` queue
- **THEN** the IndexedDB queue is deleted, `pending_queue_sweep_v1` is set, and subsequent loads are no-ops

#### Scenario: Live offline queue present on upgrade
- **WHEN** `sweepOrphanedPendingQueueOnce` runs while `localStorage` holds a live pending-grade queue
- **THEN** the IndexedDB mirror is preserved and `pending_queue_sweep_v1` is set

#### Scenario: Concurrent upgrade tabs
- **WHEN** multiple callers invoke `sweepOrphanedPendingQueueOnce` simultaneously
- **THEN** at most one transaction commits the sweep, losing transactions abort cleanly, and zero unhandled rejections occur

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
