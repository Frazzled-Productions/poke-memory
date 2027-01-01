## MODIFIED Requirements

### Requirement: Per-grade push queue (baseline)

`enqueueGrade` SHALL coalesce by card id and locale, stamp a monotonic revision, push on a 200 ms
debounce and persist on a 500 ms debounce, skipping in-step cards. With no client or user it SHALL
clear the persisted queue. A drain SHALL batch up to 200 rows per upsert (falling back to
`pushSingleCard` on `23514`), keep failed cards and entries whose revision changed mid-flight, and
stamp `lastPushAt` on any success. On mount the hook SHALL seed from the persisted queue and drain.

#### Scenario: Multiple cards queued in one drain

- **WHEN** three graded cards are queued when the debounce timer fires
- **THEN** they are sent in one batched upsert instead of three separate HTTP requests

#### Scenario: More than 500 cards queued in one drain

- **WHEN** 520 graded cards are drained together
- **THEN** they are chunked into batches of at most 200 rows so no request exceeds the 500-row gateway limit

#### Scenario: Multi-card batch hits regression trigger

- **WHEN** a batched upsert of three cards fails with `23514`
- **THEN** each card is retried individually via `pushSingleCard`, rejected rows leave the queue, and valid rows succeed

#### Scenario: Offline for three drains

- **WHEN** three drains in a row all fail
- **THEN** `markPushFailed` runs once on the third, Background Sync is registered, and the queue stays persisted

#### Scenario: Cloud row is newer

- **WHEN** `pushSingleCard` returns `"rejected"`
- **THEN** the card leaves the queue and no failure is counted

#### Scenario: Same card re-graded during a drain

- **WHEN** a card is re-graded while its push is in flight, and that stale push resolves `"ok"` or `"rejected"` before the next drain
- **THEN** the newer revision stays in the queue and persisted storage until the next drain pushes it, and stale rejections do not increment the consecutive failure count

#### Scenario: One drain fails

- **WHEN** a drain fails and nothing else happens
- **THEN** no retry is scheduled, and the next grade, a hide or a later mount sends those cards

#### Scenario: App closed with cards queued

- **WHEN** the tab was killed with a persisted queue and `lastPushFailed` false
- **THEN** the next mount seeds the queue and drains it

Source: `lib/sync/usePerGradeSync.ts`, `lib/sync/pendingQueueReconcile.ts`, `lib/sync/cloud.ts`, `components/sync/usePerGradeSync.test.tsx`, `lib/sync/pendingQueueReconcile.test.ts`.
