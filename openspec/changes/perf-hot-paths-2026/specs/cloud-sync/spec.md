## MODIFIED Requirements

### Requirement: Cloud reads outside the pull (baseline)

`pullAndMerge` SHALL NOT be the only reader of `card_reviews`. For a signed-in player with no superuser
flag, Stats and Journey SHALL call `pullSession` on load only when `lastPullAt` is absent or older than
60 seconds, showing `applyCloudAuthoritative` over the seed without saving or moving any cursor. Force
pull and superuser exit cleanup SHALL replace local state with cloud state and stamp `lastPullAt`. None
of these runs the tombstone check.

#### Scenario: Stats opens with the cloud reachable

- **WHEN** a signed-in player opens Stats with a stale or missing `lastPullAt` and `pullSession` succeeds
- **THEN** the page shows cloud state, and the saved session and `lastPullAt` are unchanged

#### Scenario: Stats opens right after a recent pull

- **WHEN** a signed-in player opens Stats within 60 seconds of `lastPullAt`
- **THEN** `pullSession` is skipped and the page renders directly from local state

#### Scenario: Cloud read fails on Stats

- **WHEN** `pullSession` returns null
- **THEN** the page keeps showing local state

Source: `app/stats/page.tsx`, `app/journey/page.tsx`, `components/settings/ForcePullSection.tsx`, `lib/superuser/SuperuserContext.tsx`.

### Requirement: Pulls read every row in a stable order (baseline)

`pullSession`, `pullStreak` and `pullGradeLog` SHALL page through `fetchAllPages` (1000 rows a page,
stopping at a short page, null if any page errors), each with a total `.order()` before `.range()`.
`pullSession` SHALL drop rows with a null `subject_key` and accept optional `sinceUpdatedAt`
(`.gt("updated_at", ...)`). `pullGradeLog` SHALL accept optional `sinceOccurredAt`
(`.gt("occurred_at", ...)`).

#### Scenario: Exactly one full page

- **WHEN** a table holds exactly 1000 rows for the user
- **THEN** a second request confirms there are no more, and all 1000 are returned

#### Scenario: Incremental card pull with cursor

- **WHEN** `pullSession` is called with `sinceUpdatedAt` set
- **THEN** the query filters with `.gt("updated_at", sinceUpdatedAt)` while keeping `.order()` before `.range()`

#### Scenario: Incremental grade-log pull with cursor

- **WHEN** `pullGradeLog` is called with `sinceOccurredAt` set
- **THEN** the query filters with `.gt("occurred_at", sinceOccurredAt)` while keeping `.order()` before `.range()`

#### Scenario: A later page errors

- **WHEN** the second page returns an error
- **THEN** the whole fetch returns null

Source: `lib/sync/paginatedFetch.ts`, `lib/sync/cloud.ts`, `lib/sync/streak.ts`, `lib/sync/gradeLog.ts`, `lib/sync/pagination-order.test.ts`.

### Requirement: Settings blob, last write wins (baseline)

Each pull SHALL read the blob, `updated_at`, `last_reset_at`, and regional columns (`timezone`,
`date_format`, `push_notification_hour`) in one query, and `pullAndMerge` SHALL run independent read
legs concurrently via `Promise.all`. A null or empty blob counts as no cloud settings. A non-empty blob
SHALL apply over `DEFAULT_SETTINGS` when local has no settings, `lastSettingsPullAt` is null, or
`updated_at` is newer, keeping device-local keys and missing favourite keys.

#### Scenario: Single settings query carries regional prefs

- **WHEN** `pullAndMerge` runs for a signed-in user
- **THEN** `user_settings` is queried once for both settings and regional columns, and independent pull legs execute in parallel

#### Scenario: Cloud settings are newer

- **WHEN** the row's `updated_at` is later than `lastSettingsPullAt`
- **THEN** the blob is applied, `appVisitCount` and `activePokemonNameLocale` stay as they were, and the last-pushed snapshot is saved before `saveSettings`, so the listener sees no difference

#### Scenario: Stored settings, no settings cursor

- **WHEN** this device has stored settings, `lastSettingsPullAt` is null and the row has an `updated_at`
- **THEN** the cloud blob is applied over the stored settings

#### Scenario: Cloud blob lacks a favourite key

- **WHEN** the blob has no favourite key and this device holds a value for it
- **THEN** the device keeps the value, the snapshot holds the default, and the listener pushes the value up

#### Scenario: Reset-only row

- **WHEN** the row has `last_reset_at` but an empty blob
- **THEN** no settings are applied and the tombstone check still runs

#### Scenario: Incremental pull falls back to full pull on reset or cold device

- **WHEN** a pull detects a newer `last_reset_at` or has no local session or no `lastPullAt`
- **THEN** full `card_reviews` rows are fetched before merging, while `grade_log` always pulls in full concurrently and merges against fresh IDB contents inside the serialised `readwrite` transaction so overlapping local appends, late offline cloud grades, and older failed local grades are all preserved

Source: `lib/sync/settings.ts`, `lib/sync/pullAndMerge.ts`, `lib/gradelog/persistence.ts`, `lib/settings/lastPushedSnapshot.ts`.

### Requirement: Per-grade push queue (baseline)

`enqueueGrade` SHALL coalesce by card id and locale, push on a 200 ms debounce and persist on a 500 ms
debounce, skipping in-step cards. With no client or user it SHALL clear the persisted queue. A drain
SHALL batch multiple cards into chunks of at most 200 rows per upsert (falling back to per-row
`pushSingleCard` on `23514`), keep failed or newer cards, and stamp `lastPushAt` on any success. On mount
the hook SHALL seed from the persisted queue and drain.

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

- **WHEN** a card is re-graded while its push is in flight, and that push succeeds before the next drain
- **THEN** the newer state leaves the queue unsent, under the same key, and the cloud keeps the older state until the card is graded again. This looks like a bug (#2333)

#### Scenario: One drain fails

- **WHEN** a drain fails and nothing else happens
- **THEN** no retry is scheduled, and the next grade, a hide or a later mount sends those cards

#### Scenario: App closed with cards queued

- **WHEN** the tab was killed with a persisted queue and `lastPushFailed` false
- **THEN** the next mount seeds the queue and drains it

Source: `lib/sync/usePerGradeSync.ts`, `lib/sync/cloud.ts`, `components/sync/usePerGradeSync.test.tsx`.

## ADDED Requirements

### Requirement: D1 performance indexes on card_reviews

The D1 schema SHALL maintain a partial index `card_reviews_user_due` on `(user_id, due_date) WHERE
hidden_since IS NULL` for due-card push queries and a composite index `card_reviews_user_updated` on
`(user_id, updated_at)` for incremental sync pulls.

#### Scenario: Fresh D1 migration creates both indexes

- **WHEN** all migrations in `db/d1/migrations/` are applied to a fresh SQLite/D1 database
- **THEN** both `card_reviews_user_due` and `card_reviews_user_updated` exist in `sqlite_master`

Source: `db/d1/migrations/0005_card_reviews_perf_indexes.sql`.
