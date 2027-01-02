# cloud-sync Specification

## Purpose
How a signed-in player's review state moves between the device and Supabase: the pull and merge, the
per-grade push and its fallbacks, the grade log, the sync status, and the database rules that guard
them. This is the baseline: current behaviour on `qa` at d2456f44, written from code and tests, not
what it should be. A requirement that records behaviour which looks wrong says so and names the issue.
Line references are to that commit. The first-arrival choice between local and cloud belongs to
`accounts-and-auth`, and the Force pull control to `settings-onboarding-and-i18n`.

## Requirements

### Requirement: Local-first storage, with the cloud for signed-in players only (baseline)

The app SHALL treat device storage as the working copy. Every pull and push SHALL do nothing without
both a client and a user id, so a guest never touches the cloud. Sync failures SHALL NOT interrupt
review: `pullAndMerge` never throws and reports `"ok"`, `"error"` or `"skipped"`.

#### Scenario: Guest mode

- **WHEN** `pullAndMerge` is called with no client or no user id
- **THEN** it returns `"skipped"` and makes no request

#### Scenario: Card pull fails

- **WHEN** `pullSession` returns null
- **THEN** `pullAndMerge` returns `"error"` and local state is unchanged

Source: `lib/sync/pullAndMerge.ts:137`, `lib/sync/pullAndMerge.ts:148`, `lib/sync/pullAndMerge.ts:629`, `lib/sync/usePerGradeSync.ts:199`, `lib/sync/useOnlineReconnectSync.ts:65`.

### Requirement: Superuser mode writes nothing to the cloud (baseline)

While any superuser flag is on, the push paths SHALL receive a null client and user. Sign-in and
visibility pulls SHALL still read, with `superuserPaused` set, which suppresses the locale push-back
and the grade-log re-push. The reconnect path receives null too, so it neither pulls nor pushes.

#### Scenario: Superuser flag on during a sign-in pull

- **WHEN** a pull runs with `superuserPaused` true and the merged locales differ from the cloud
- **THEN** local settings update and no `pushSettings` or grade-log upsert is sent

Source: `components/sync/AutoSyncOnChange.tsx:48`, `components/sync/OnlineReconnectSync.tsx:21`, `components/sync/SignInPull.tsx:17`, `components/sync/SyncOnVisible.tsx:19`, `lib/sync/pullAndMerge.ts:458`, `lib/sync/pullAndMerge.ts:576`, `components/review/ReviewSession.tsx:1122`.

### Requirement: What starts a pull (baseline)

A pull SHALL run once per transition of the user id to a non-null value (cold load included), after
`guardAccountSwitch` has finished; when the tab returns after at least 30 seconds hidden, unless the
route is `/` or a review session is active; and on the browser `online` event or a service worker
replay message, which are not gated on an active session.

#### Scenario: Back to the tab on the practice page

- **WHEN** the tab becomes visible after 60 seconds hidden on route `/`
- **THEN** no pull runs

#### Scenario: Same user re-renders

- **WHEN** the auth hook re-renders with the user id already pulled
- **THEN** no second pull runs; signing out resets this, so a later sign-in pulls again

Source: `lib/sync/useSignInPull.ts:42`, `lib/sync/useSignInPull.ts:49`, `lib/sync/useVisibilityPull.ts:10`, `lib/sync/useVisibilityPull.ts:12`, `lib/sync/useVisibilityPull.ts:59`, `lib/sync/useOnlineReconnectSync.ts:80`, `lib/sync/useOnlineReconnectSync.ts:152`, `lib/sync/useOnlineReconnectSync.ts:167`.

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

### Requirement: Cloud rows with no local card are added (baseline)

When seed data is passed, a cloud row with no local card SHALL be built from the seed and appended, so
progress in other enrolled languages arrives on a new device. A row whose type or subject cannot be
resolved against the seed SHALL be dropped. On a device with no session, the base session SHALL be
built from settings already applied by this pull.

#### Scenario: Japanese progress on a fresh device

- **WHEN** the session holds only `en` cards and the cloud has a `ja` name row
- **THEN** a `ja` card is appended with the cloud state

#### Scenario: Species not in the seed

- **WHEN** a cloud row names a species the seed lacks
- **THEN** no card is added and the merge continues

Source: `lib/sync/cloud.ts:528`, `lib/sync/cloud.ts:668`, `lib/sync/cloud.ts:679`, `lib/sync/pullAndMerge.ts:331`, `lib/sync/cloud.test.ts:687`, `lib/sync/cloud.test.ts:749`.

### Requirement: A cloud row seen but never reviewed is reset on read (baseline)

A cloud row with `first_seen` set and `last_review` null SHALL be applied as a new card (FSRS fields
zero, `firstSeen` null, `seenInPasture` false, cloud `due_date` kept) with a console warning. Missing
`hidden_since`, `seen_in_pasture` and `locale` SHALL read as null, false and `"en"`.

#### Scenario: In-step row in the cloud

- **WHEN** a pulled row has `first_seen` set and `last_review` null
- **THEN** the card becomes new, and it is not left as introduced but never reviewed

Source: `lib/sync/cloud.ts:433`, `lib/sync/cloud.ts:436`, `lib/sync/cloud.ts:439`, `lib/sync/cloud.ts:441`.

### Requirement: The pull cursor (baseline)

At the end of a pull, `pullAndMerge` SHALL re-read the sync status, then write `lastPullAt` as the
latest `updated_at` among the pulled rows, whether or not the merge applied them, plus
`lastSettingsPullAt`, `lastSeenResetAt` and `ownerUserId`; other fields keep their fresh values.

This looks like a bug: a row skipped once is older than the cursor from then on, so it is never applied
unless the card changes again (#2230).

#### Scenario: Two devices grade the same card on the same day

- **WHEN** this device keeps its local card under the same-day rule, and a later pull carries the same cloud row
- **THEN** the card stays at its local state, on that pull and on later days

#### Scenario: Pull finds no rows

- **WHEN** the user has no `card_reviews` rows
- **THEN** `lastPullAt` is the device clock at that moment

#### Scenario: A push fails while a pull is running

- **WHEN** `markPushFailed` runs between the start and end of a pull
- **THEN** the final write keeps `lastPushFailed` true

#### Scenario: Session save fails

- **WHEN** `saveSession` reports a failure
- **THEN** `pullAndMerge` returns `"error"` and writes no cursor

Source: `lib/sync/pullAndMerge.ts:351`, `lib/sync/pullAndMerge.ts:619`, `lib/sync/pullAndMerge.ts:622`, `lib/sync/cloud.ts:402`.

### Requirement: Cold-load wake-up (baseline)

`pullAndMerge` SHALL dispatch `SYNC_PULL_APPLIED_EVENT` only if local had no session or an entirely
pristine one and the merge changed a `lastReview` or `firstSeen` or added cards.

#### Scenario: Pull lands after the practice page mounted

- **WHEN** the saved session is pristine and the pull brings progress
- **THEN** the event fires so `ReviewSession` refreshes

#### Scenario: Pull during a review

- **WHEN** any local card has progress
- **THEN** the event does not fire

Source: `lib/sync/pullAndMerge.ts:59`, `lib/sync/pullAndMerge.ts:301`, `lib/sync/pullAndMerge.ts:360`, `lib/sync/pullAndMerge.ts:99`.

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

### Requirement: Settings push sends only changed keys (baseline)

`AutoSyncOnChange` SHALL diff saved settings against the last-pushed snapshot by top-level key, leaving
out device-local keys, and send only a non-empty patch through `merge_user_settings`, which deep-merges
and sets `updated_at`. With no snapshot, keys equal to their default SHALL be left out. This path SHALL
advance the snapshot only after a successful push; a pull also writes it, with no push. A rejected or
failed push waits for the next save.

#### Scenario: First push from a device

- **WHEN** there is no snapshot and a sub-object equals its default
- **THEN** that key is not sent, so it cannot overwrite a richer cloud value

#### Scenario: Push fails

- **WHEN** `pushSettings` returns false
- **THEN** the snapshot stays put and the next save resends those keys

Source: `components/sync/AutoSyncOnChange.tsx:63`, `components/sync/AutoSyncOnChange.tsx:66`, `components/sync/AutoSyncOnChange.tsx:73`, `lib/sync/pullAndMerge.ts:255`, `lib/sync/pullAndMerge.ts:441`, `lib/settings/lastPushedSnapshot.ts:114`, `lib/settings/lastPushedSnapshot.ts:119`, `lib/sync/settings.ts:30`, `db/migrations/037_merge_user_settings_deep.sql:9`, `db/migrations/037_merge_user_settings_deep.sql:14`.

### Requirement: The settings merge refuses settings that lose data

The Worker's settings merge SHALL refuse, with code 23514 and no write, a patch whose result removes a
streak spend date, drops the balance with no new spend, removes a badge, turns off a one-way onboarding
flag or lowers an onboarding counter (both unless `onboardingResetAt` advanced), turns off
`typedEntryOnboardingShown` or `mcCardOnboardingShown` (never bypassed), or removes a learning locale not
in `removedLocales`. These are the rules of Postgres migration 038.

#### Scenario: Stale device drops a badge

- **WHEN** an update's `earnedBadges` lacks a badge id the row holds
- **THEN** the update fails with 23514 and `pushSettings` returns false

#### Scenario: Locale removed with a tombstone

- **WHEN** a patch removes `ja` from `learningLocales` and adds it to `removedLocales`
- **THEN** the merge accepts it

#### Scenario: Onboarding reset on another device

- **WHEN** a patch turns off `statsHintDismissed` with a newer `onboardingResetAt`
- **THEN** the merge accepts it

Source (planned): `lib/db/rpc/mergeUserSettings.ts`; rules from
`db/migrations/038_user_settings_reject_regression_trigger.sql`.

### Requirement: Locale sets union across devices (baseline)

On every pull with a cloud blob, `learningLocales` and `removedLocales` SHALL be merged from the values
held before the blob was applied: removed is the union, learning is the union minus removed, with
`"en"` always present and never removable. The active locale SHALL fall back when no longer enrolled.
Only if the cloud's sets differ from the merged sets, and not paused by superuser mode, SHALL the result be pushed
back, fire-and-forget. A change to the active locale alone SHALL NOT push.

#### Scenario: Tombstone on another device

- **WHEN** the cloud lists `ja` in `removedLocales` and this device has `ja` enrolled and active
- **THEN** `ja` leaves the local set and the active locale falls back

#### Scenario: Local enrolment not yet in the cloud

- **WHEN** this device has `zh-Hans` enrolled and the cloud does not, with no tombstone
- **THEN** the union is saved and pushed back

Source: `lib/sync/pullAndMerge.ts:194`, `lib/sync/pullAndMerge.ts:395`, `lib/sync/pullAndMerge.ts:402`, `lib/sync/pullAndMerge.ts:415`, `lib/sync/pullAndMerge.ts:458`, `lib/sync/settings.ts:263`, `lib/sync/settings.ts:280`.

### Requirement: Regional prefs and banner dismissals (baseline)

Each pull SHALL copy non-null `timezone`, `date_format` and `push_notification_hour` columns over local
values and save only on a difference. An invalid date format or hour reads as null; `timezone` is not
validated. These columns are written through
their own `update`, which creates no row. Cloud `dismissedMtBannerLocales` SHALL be added to the
standalone localStorage keys, never removing a local dismissal, whenever a blob is present.

#### Scenario: Cloud timezone is null

- **WHEN** the row has a `date_format` and no `timezone`
- **THEN** the date format is applied and the local timezone is kept

#### Scenario: No settings row yet

- **WHEN** `pushRegionalPrefs` runs and the user has no row
- **THEN** nothing is created and it returns true

Source: `lib/sync/pullAndMerge.ts:271`, `lib/sync/pullAndMerge.ts:478`, `lib/sync/pullAndMerge.ts:489`, `lib/sync/settings.ts:77`, `lib/sync/settings.ts:106`, `lib/sync/settings.ts:122`, `lib/sync/settings.ts:131`, `lib/sync/settings.ts:136`.

### Requirement: Streak days union across devices (baseline)

`pullAndMerge` SHALL union cloud and local streak dates, sorted and deduplicated, and on a change save
them, dispatch `STREAK_UPDATED_EVENT` and bump the session storage key. `AutoSyncOnChange` SHALL upsert
all local dates on `STREAK_UPDATED_EVENT`, ignoring duplicates. A failure in either direction never
changes the sync result. The database SHALL reject a date later than tomorrow.

#### Scenario: Streak earned on a phone

- **WHEN** the cloud has a date the laptop lacks
- **THEN** the laptop saves the union and open views update

Source: `lib/sync/pullAndMerge.ts:508`, `lib/sync/pullAndMerge.ts:511`, `lib/sync/streak.ts:18`, `lib/sync/streak.ts:65`, `components/sync/AutoSyncOnChange.tsx:81`, `db/migrations/021_streak_days_no_future_date.sql:25`.

### Requirement: Grade log storage (baseline)

The grade log SHALL be stored in IndexedDB, in localStorage when IndexedDB is unavailable, with
`occurredAt` as each entry's key. Legacy entries without one get a deterministic value from their date
and position. If any stored entry fails the shape check, the whole log reads as empty. Only the
localStorage path trims, oldest first, to 4.5 MB, keeping at least 100 entries. Writers fire
`GRADE_LOG_CHANGED_EVENT`; `appendGradeEntry` also fires `GRADE_LOG_APPENDED_EVENT`.

#### Scenario: Legacy entries on one date

- **WHEN** two stored entries for a date have no `occurredAt`
- **THEN** they get noon UTC and noon UTC plus 1 ms

#### Scenario: One corrupt entry

- **WHEN** one stored entry has an invalid grade
- **THEN** `loadGradeLog` returns an empty log

Source: `lib/gradelog/persistence.ts:93`, `lib/gradelog/persistence.ts:99`, `lib/gradelog/persistence.ts:132`, `lib/gradelog/persistence.ts:140`, `lib/gradelog/persistence.ts:175`, `lib/gradelog/persistence.ts:200`, `lib/gradelog/persistence.ts:258`, `lib/gradelog/persistence.ts:305`, `lib/gradelog/persistence.test.ts`.

### Requirement: Grade log push and pull (baseline)

A new entry that is not held SHALL be pushed from `GRADE_LOG_APPENDED_EVENT`. Grade-log upserts SHALL
use `(user_id, occurred_at)` with duplicates ignored, through one column mapping. A push result SHALL be
`"rejected"` only for SQLSTATE class 22 or 23, otherwise `"failed"`. Each pull SHALL union the cloud log
by `occurredAt`, local winning a tie, and save and notify only when the length changes. A failure never
changes the sync result.

#### Scenario: RLS denial is not a row rejection

- **WHEN** an upsert fails with 42501
- **THEN** the result is `"failed"`, not `"rejected"`

#### Scenario: Cloud adds nothing

- **WHEN** every cloud entry's `occurredAt` is already local
- **THEN** nothing is written and no event fires

Source: `components/sync/AutoSyncOnChange.tsx:93`, `lib/sync/gradeLogPush.ts:17`, `lib/sync/gradeLog.ts:17`, `lib/sync/gradeLog.ts:38`, `lib/sync/gradeLog.ts:110`, `lib/sync/gradeLog.ts:112`, `lib/sync/gradeLog.ts:207`, `lib/sync/pullAndMerge.ts:551`, `lib/sync/pullAndMerge.ts:560`, `db/migrations/006_grade_log.sql:18`.

### Requirement: Grade log re-push (baseline)

After a successful `pullGradeLog`, and not under superuser mode, `pullAndMerge` SHALL push local entries
the cloud lacks. It SHALL send oldest first, at most 1000 rows and 25 requests a cycle, 200 rows a request.
A rejected batch SHALL be bisected, and a single rejected row remembered for this page load. A
`"failed"` result SHALL stop the leg for the cycle and remember nothing.

#### Scenario: One poisoned row in a batch

- **WHEN** the server rejects a batch of 200 with one bad row
- **THEN** the batch is halved until the bad row stands alone, the others land, and it is not retried this page load

#### Scenario: Server error mid-cycle

- **WHEN** a request returns a 5xx
- **THEN** the leg stops, nothing is blacklisted, and the entries wait for a later cycle

#### Scenario: Grade pull failed

- **WHEN** `pullGradeLog` returns null
- **THEN** nothing is re-pushed

#### Scenario: Entries left out

- **WHEN** an entry fails `isGradeLogEntry`, is dated before the UTC date of `last_reset_at`, is held in this tab, is not older than `HELD_COPY_STALE_MS`, or was rejected this page load
- **THEN** it is not sent this cycle

Source: `lib/sync/pullAndMerge.ts:576`, `lib/sync/gradeLogRepush.ts:20`, `lib/sync/gradeLogRepush.ts:23`, `lib/sync/gradeLogRepush.ts:26`, `lib/sync/gradeLogRepush.ts:33`, `lib/sync/gradeLogRepush.ts:50`, `lib/sync/gradeLogRepush.ts:74`, `lib/sync/gradeLogRepush.ts:112`, `lib/sync/gradeLogRepush.ts:137`, `lib/sync/gradeLogRepush.ts:141`, `lib/sync/gradeLogRepush.test.ts:125`, `lib/sync/gradeLogRepush.test.ts:189`.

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

### Requirement: Queue persistence and its IndexedDB mirror (baseline)

`savePendingQueue` SHALL write `ReviewableCard[]` to localStorage and mirror it, fire-and-forget, to
IndexedDB as `CloudRow[]` for the service worker. `clearPendingQueue` SHALL remove both. On load, array
entries without `id`, `cardType`, `subjectKey` and an object `state` SHALL be dropped individually.

#### Scenario: Partly corrupt queue

- **WHEN** a stored queue has one entry with no `state`
- **THEN** that entry is dropped and the others load

Source: `lib/sync/persistence.ts:202`, `lib/sync/persistence.ts:217`, `lib/sync/persistence.ts:240`, `lib/sync/persistence.ts:249`, `lib/sync/persistence.ts:257`, `lib/sync/cloud.ts:196`, `components/sync/persistedGradeQueue.test.tsx`.

### Requirement: Undo hold (baseline)

A grade enqueued with `hold: true` SHALL stay out of the shared queue and its mirror, with a per-tab
localStorage copy, until the next held grade, unmount, 30 seconds hidden, pagehide, or 300 seconds from
grading. On commit the card joins the queue and its grade-log entry is pushed. The session fallback
SHALL skip held cards. A leftover copy SHALL count as committed only for the same user, and only if left
by this tab or older than `HELD_COPY_STALE_MS` (330 seconds).

#### Scenario: Undo inside the window

- **WHEN** the player undoes a held grade
- **THEN** the card and its grade-log entry never reach the cloud

#### Scenario: Reload during a hold

- **WHEN** the same tab reloads with a held copy for the same user
- **THEN** the grade is queued as committed and drained

#### Scenario: Another tab's live hold

- **WHEN** a mount finds another tab's copy younger than 330 seconds
- **THEN** it is left alone

#### Scenario: Sync goes away mid-hold

- **WHEN** a hold commits after sign-out or with a superuser flag on
- **THEN** the slot and copy are cleared and nothing is pushed

#### Scenario: In-step grade

- **WHEN** a held card is in-step
- **THEN** only its grade-log entry is held

Source: `lib/sync/heldGrade.ts:38`, `lib/sync/heldGrade.ts:47`, `lib/sync/heldGrade.ts:54`, `lib/sync/heldGrade.ts:148`, `lib/sync/heldGrade.ts:186`, `lib/sync/heldGrade.ts:223`, `lib/sync/usePerGradeSync.ts:386`, `lib/sync/usePerGradeSync.ts:419`, `lib/sync/usePerGradeSync.ts:451`, `lib/sync/usePerGradeSync.ts:559`, `lib/sync/pushWithFallback.ts:141`, `lib/gradelog/persistence.ts:246`, `components/sync/undoHoldAcceptance.test.tsx`, `components/sync/undoHoldTabsAndUsers.test.tsx`, `components/sync/usePerGradeSyncHold.test.tsx`.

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

### Requirement: Sync route (baseline)

`POST /api/sync` SHALL check the body before auth: invalid JSON or non-array `cards` answers 400. No
session answers 401. A payload or row naming another user answers 403. An empty `cards` array answers 200 with no card write. Rows SHALL go through the
scope helper with `user_id` from the session, `locale` defaulting to `"en"`, no `updated_at`, and no
`seen_in_pasture` when absent or null. Cards SHALL go in batches of 200, each one D1 batch tried up to 3
times 100 ms apart. (#2206)

#### Scenario: Not signed in

- **WHEN** a valid body arrives with no session
- **THEN** the route answers 401 and writes nothing

#### Scenario: The first account's queue under the second account's cookie

- **WHEN** a beacon or the service worker's stored queue names user A and the session is B's
- **THEN** the route answers 403 `wrong_user` and writes nothing

#### Scenario: One transient failure

- **WHEN** the first batch fails with a generic error and the second try succeeds
- **THEN** the route answers 200

#### Scenario: Schema mismatch

- **WHEN** a batch fails with a class 42 code, such as `42703`
- **THEN** no retry runs and the route answers 409 `structural_error` with that code

#### Scenario: Regression trigger rejects a batch

- **WHEN** a batch fails with 23514
- **THEN** its rows are upserted one by one and 23514 rows are skipped

#### Scenario: A batch lands nothing

- **WHEN** a batch runs out of retries, or no row lands after the fallback
- **THEN** the route answers 502 `partial_failure`

#### Scenario: Non-object entry in cards

- **WHEN** an entry in `cards` is null
- **THEN** the route throws and answers an unhandled 500, because row shapes are not validated (#2232)

#### Scenario: Body is JSON null

- **WHEN** the body is the JSON value `null`
- **THEN** the route throws reading `cards`, before any 400 check, and answers an unhandled 500

#### Scenario: All batches land

- **WHEN** every batch is written
- **THEN** the route answers 200

Source (planned): `app/api/sync/route.ts`, `lib/db/scope.ts`; tests `app/api/sync/route.test.tsx`.

### Requirement: Beacon grade-log leg (baseline)

The route SHALL treat `gradeLog` as untrusted and best-effort: a non-array is ignored, entries failing
`isGradeLogEntry` are dropped, at most 200 are kept, and they are upserted with duplicates ignored. It
SHALL start after auth, alongside the card leg, be awaited on every return, and never change the response.

#### Scenario: Grade log fails, cards succeed

- **WHEN** the `grade_log` upsert errors
- **THEN** the route still answers 200

#### Scenario: Cards hit a structural error

- **WHEN** the card leg returns 409
- **THEN** valid grade-log entries are still written

#### Scenario: Held entry with no cards

- **WHEN** `cards` is empty and `gradeLog` holds a valid entry
- **THEN** the route answers 200 and the entry is written

Source: `app/api/sync/route.ts:24`, `app/api/sync/route.ts:63`, `app/api/sync/route.ts:66`, `app/api/sync/route.ts:72`, `lib/sync/gradeLog.ts:70`, `app/api/sync/routeGradeLog.test.tsx:128`, `app/api/sync/routeGradeLog.test.tsx:185`, `app/api/sync/routeGradeLog.test.tsx:216`.

### Requirement: Reconnect catch-up pulls first (baseline)

On `online` or a replay message, with one run at a time, the hook SHALL reset the structural probe and
pull. If the pull errors it SHALL stop. If `lastPushFailed` is false it SHALL stop. Otherwise it SHALL
push through `pushWithFallback` and clear the failure only when every card succeeded. A replay message
SHALL be ACKed on its port before the run starts.

#### Scenario: Pull fails on reconnect

- **WHEN** `pullAndMerge` returns `"error"`
- **THEN** no push is attempted

#### Scenario: Partial failure

- **WHEN** some cards fail to push
- **THEN** `lastPushFailed` stays true

Source: `lib/sync/useOnlineReconnectSync.ts:66`, `lib/sync/useOnlineReconnectSync.ts:75`, `lib/sync/useOnlineReconnectSync.ts:80`, `lib/sync/useOnlineReconnectSync.ts:88`, `lib/sync/useOnlineReconnectSync.ts:102`, `lib/sync/useOnlineReconnectSync.ts:160`, `components/sync/useOnlineReconnectSync.test.tsx`.

### Requirement: Retry button pushes without pulling (baseline)

`retryNow` SHALL do nothing with no client or user, while a retry runs, when `lastPushFailed` is false,
or when a structural error is recorded. With `failedCardCount` 0 and no persisted queue it SHALL clear
the failure with no request. Otherwise it SHALL call `pushWithFallback` with no pull first. Success, or
nothing left to push, clears the failure; a failure keeps the flag and stamps `lastPushAttemptAt`.

#### Scenario: Structural error recorded

- **WHEN** `retryNow` runs with `structuralSyncError` set
- **THEN** no push is attempted

Source: `lib/sync/useRetryPush.ts:62`, `lib/sync/useRetryPush.ts:69`, `lib/sync/useRetryPush.ts:76`, `lib/sync/useRetryPush.ts:118`, `lib/sync/useRetryPush.ts:135`, `lib/sync/useRetryPush.ts:158`, `components/sync/useRetryPush.test.tsx`.

### Requirement: Shared push engine (baseline)

`pushWithFallback` SHALL push a non-empty persisted queue exactly, then slim it to the failed cards or
clear it; `"rejected"` cards are not retried. With no queue it SHALL use session cards with a
`lastReview`, skipping held ones, narrowed to cards reviewed today when `failedCardCount` is above 0
(all reviewed if none match). "Today" here is the UTC date. With `skipSessionWhenCountZero` and a zero
count it does nothing.

#### Scenario: Partial queue success

- **WHEN** two of three queued cards land
- **THEN** the persisted queue holds only the third

#### Scenario: Returning the next day

- **WHEN** `failedCardCount` is 2 with no queue and no card reviewed today
- **THEN** every reviewed card is pushed

Source: `lib/sync/pushWithFallback.ts:80`, `lib/sync/pushWithFallback.ts:96`, `lib/sync/pushWithFallback.ts:105`, `lib/sync/pushWithFallback.ts:114`, `lib/sync/pushWithFallback.ts:126`, `lib/sync/pushWithFallback.ts:135`, `lib/sync/pushWithFallback.ts:152`, `lib/review/session.ts:503`, `lib/sync/pushWithFallback.test.ts`.

### Requirement: Background Sync replay (baseline)

When a browser supports Background Sync, a failed push SHALL register `poke-memory:grade-sync`. On that
event the service worker SHALL ask controlled window clients to run the catch-up and return on the first
ACK. With no client or no ACK in time, it SHALL POST the IndexedDB queue to `/api/sync`. It clears the
mirror on 2xx, 401 or 403, and throws on a network error or any other status, so the browser retries.
Retrying a 400 or 409 is tracked in #2209. Elsewhere registration is a no-op.

#### Scenario: All tabs closed

- **WHEN** connectivity returns with no window client and a queue in IndexedDB
- **THEN** the worker POSTs the rows and clears the mirror on success

#### Scenario: Session expired

- **WHEN** the replay gets 401
- **THEN** the mirror is cleared and the event resolves

#### Scenario: Firefox or Safari

- **WHEN** `SyncManager` is absent
- **THEN** registration does nothing and the reconnect path remains

Source: `lib/sync/backgroundSync.ts:25`, `lib/sync/backgroundSync.ts:39`, `lib/sync/backgroundSync.ts:58`, `app/sw.ts:627`, `app/sw.ts:636`, `app/sw.ts:644`, `app/sw.ts:677`, `app/sw.ts:699`, `app/sw.ts:709`, `app/sw.ts:716`, `lib/sync/backgroundSync.test.ts:61`, `lib/sync/swReplay.test.ts`.

### Requirement: Sync status (baseline)

`SyncStatus` SHALL live in localStorage, with a field of the wrong type read as its default. Every save
SHALL dispatch a same-tab `StorageEvent`. `markPushSucceeded` SHALL NOT clear `failedCardCount` or
`structuralSyncError`, and `markPushFailed` SHALL NOT clear `lastPushAt`. Auxiliary pushes call
`markPushSucceeded`, so any leg's success clears `lastPushFailed` and stamps `lastPushAt`.

#### Scenario: Corrupt field

- **WHEN** stored `lastPullAt` is a number
- **THEN** it reads as null and the other fields survive

#### Scenario: Streak push succeeds during a card failure

- **WHEN** `lastPushFailed` is true and a streak push succeeds
- **THEN** `lastPushFailed` becomes false

Source: `lib/sync/persistence.ts:83`, `lib/sync/persistence.ts:87`, `lib/sync/persistence.ts:129`, `lib/sync/persistence.ts:142`, `lib/sync/persistence.ts:157`, `components/sync/AutoSyncOnChange.tsx:86`, `lib/sync/gradeLogPush.ts:24`, `lib/sync/persistence.test.ts`.

### Requirement: Structural errors stop retries (baseline)

On `card_reviews` pushes, SQLSTATE 42xxx, 23505 and 23503 SHALL count as structural; 23514 and `PGRST*`
SHALL NOT. A structural error SHALL be recorded at once with `lastPushFailed`. Of the push paths, only a
successful `pushSingleCard` or `pushSession` clears it, so a 2xx from `/api/sync` leaves it set. While one
is recorded, drains SHALL stop, apart from one probe per app load, reset by the `online` event or a
replay message. `pushSession` has no row-by-row fallback: a 23514 fails its batch.

#### Scenario: Deploy fixes a mismatch

- **WHEN** a structural error is recorded and the app's one probe push succeeds
- **THEN** the error clears

#### Scenario: Probe already used

- **WHEN** a second drain runs in the same app load with the error still recorded
- **THEN** it returns without pushing

#### Scenario: Keepalive push succeeds with an error recorded

- **WHEN** a structural error is recorded and the hide `fetch` answers 2xx
- **THEN** `lastPushFailed` clears and `structuralSyncError` stays

Source: `lib/sync/useSyncOnUnload.ts:168`, `lib/sync/useOnlineReconnectSync.ts:75`, `lib/sync/cloud.ts:69`, `lib/sync/cloud.ts:238`, `lib/sync/cloud.ts:256`, `lib/sync/cloud.ts:325`, `lib/sync/cloud.ts:342`, `lib/sync/structuralError.ts:38`, `lib/sync/structuralError.ts:126`, `lib/sync/structuralError.ts:143`, `lib/sync/usePerGradeSync.ts:209`, `lib/sync/structuralError.test.ts`.

### Requirement: Database guards on card rows (baseline)

`card_reviews` SHALL be keyed by `(user_id, card_type, subject_key, locale)`, the column list every
upsert uses. A D1 trigger SHALL abort an update with 23514 when `last_review` or `first_seen` becomes
null, `last_review` moves back, `reps` or `lapses` fall, `scheduled_days` falls on the same
`last_review`, or `seen_in_pasture` goes from true to false. A second trigger SHALL set `updated_at` to
server time on every update. The scope helper SHALL limit each query to its own user.

#### Scenario: A stale device writes lower reps

- **WHEN** an update has `reps` below the stored value
- **THEN** it fails with 23514 and the row is unchanged

#### Scenario: Client sends no timestamp

- **WHEN** a push updates a row
- **THEN** `updated_at` is the server's time

#### Scenario: Two users with the same card

- **WHEN** users A and B both push the same card key
- **THEN** each has their own row and neither push touches the other's

Source (planned): `db/d1/migrations/0001_schema.sql`, `lib/db/scope.ts`, `lib/sync/cloud.ts:41`; the
D1 port of `lib/sync/integration/regression-trigger.test.ts` and `onconflict-pk-parity.test.ts`.

### Requirement: CHECK constraints share the regression code (baseline)

D1 CHECK constraints SHALL bound `locale`, `fsrs_state`, `stability` and `difficulty` on `card_reviews`.
A CHECK failure SHALL reach callers as 23514, as the triggers do, so clients and the route treat such a
row as if the cloud row were newer.

#### Scenario: A row breaks a CHECK constraint

- **WHEN** `pushSingleCard` sends a `difficulty` above 10
- **THEN** it returns `"rejected"` and the card leaves the queue

Source (planned): `db/d1/migrations/0001_schema.sql`, `lib/db/errors.ts`, `lib/sync/cloud.ts:336`.

### Requirement: Resetting progress (baseline)

`reset_all_progress` SHALL run in the Worker as one atomic D1 batch for the session user: refuse a
repeat within 5 seconds, delete the user's `card_reviews`, `grade_log` and `streak_days` rows, and
stamp `last_reset_at` and `updated_at`, keeping the settings. `resetAllProgressEverywhere` SHALL clear
local only after it succeeds. A pull seeing a newer `last_reset_at` (or a null cursor) SHALL clear
local before merging. Either way the owner stays. Two scenarios look like bugs (#2231, #2334).

#### Scenario: Cloud reset fails

- **WHEN** the RPC errors
- **THEN** local stays intact and the result is `cloud-reset-failed`

#### Scenario: Reset on another device

- **WHEN** a pull sees a newer `last_reset_at`
- **THEN** local progress is cleared before the merge and the new value is stored as `lastSeenResetAt`

#### Scenario: Reset on this device, then a pull

- **WHEN** this device reset, then a later pull runs
- **THEN** local progress is cleared a second time, because the local clear also removed `lastSeenResetAt`

#### Scenario: Stale row after a reset

- **WHEN** a row is inserted dated before the UTC date of `last_reset_at`
- **THEN** the D1 INSERT trigger aborts it with 23514

#### Scenario: Queued rows at a reset

- **WHEN** local is cleared, on this device or after a reset on another device, with rows in the pending-queue mirror
- **THEN** the mirror is removed from IndexedDB with the localStorage copy, so the service worker has nothing to replay

#### Scenario: Cloud reset fails with rows queued

- **WHEN** the RPC errors with rows in the pending queue
- **THEN** the queue stays in both localStorage and IndexedDB

#### Scenario: Stale row dated the reset day

- **WHEN** a row is inserted dated the same UTC day as `last_reset_at`
- **THEN** the trigger lets it in, even if it was graded before the reset

#### Scenario: Settings row cannot be read

- **WHEN** a pull's settings read fails after a reset elsewhere
- **THEN** local is not cleared on this pull, the merge continues, and the next pull clears it

#### Scenario: Batch fails halfway

- **WHEN** one statement of the reset batch fails
- **THEN** no row is deleted and `last_reset_at` is unchanged

Source (planned): `lib/db/rpc/resetAllProgress.ts`, `db/d1/migrations/0001_schema.sql`,
`lib/sync/reset.ts:50`, `lib/sync/pullAndMerge.ts:174`, `lib/sync/pullAndMerge.ts:624`,
`lib/storage/reset.ts:22`, `lib/storage/reset.ts:53-58`, `lib/sync/pullAndMerge.test.ts:741`.

### Requirement: Deleting an account (baseline)

`deleteAccountEverywhere` SHALL call `delete_account` first; on success it SHALL clear local progress
and sweep every `poke-memory:*` key, settings included. The Worker SHALL delete the user's rows in every
table, and the account itself, in one atomic D1 batch.

#### Scenario: Delete fails

- **WHEN** the RPC errors
- **THEN** local data stays and the result is `cloud-delete-failed`

#### Scenario: Delete succeeds

- **WHEN** the RPC succeeds
- **THEN** no cloud row of that user remains and local progress is cleared

Source (planned): `lib/sync/deleteAccount.ts:41`, `lib/sync/deleteAccount.ts:77`,
`lib/db/rpc/deleteAccount.ts`; tests `lib/sync/deleteAccount.test.ts`.

### Requirement: Switching account on a device (baseline)

Before the app is given the new user, `guardAccountSwitch` SHALL compare `ownerUserId` with them. Equal does
nothing; null records them as owner. On a different user it SHALL archive the outgoing state, clear its
local data (settings included, device-level keys and archives kept), stamp fresh cursors, and restore the
incoming user's archive with its cursors. If archiving or clearing fails, no pull or push SHALL run.
Open item held in ops #417.

#### Scenario: Guest signs in

- **WHEN** `ownerUserId` is null
- **THEN** the guard clears nothing and records them as owner, with the claim pending

#### Scenario: Returning user on a shared device

- **WHEN** user A signs in after user B, and A has an archive
- **THEN** B is archived, A's data and cursors are restored, and the pull continues from them

#### Scenario: Grades of the previous user still queued

- **WHEN** user B signs in while user A's grades wait in the pending queue
- **THEN** they are archived with A and never pushed as B

#### Scenario: Archive fails

- **WHEN** `archiveUserData` fails
- **THEN** a warning is logged, nothing is cleared, and nothing is pulled or pushed for the new user

Source: `lib/sync/guardAccountSwitch.ts:66`, `lib/sync/guardAccountSwitch.ts:109`, `lib/sync/guardAccountSwitch.ts:114`, `lib/sync/guardAccountSwitch.ts:120`, `lib/sync/guardAccountSwitch.ts:130`, `lib/sync/guardAccountSwitch.ts:139`, `lib/sync/guardAccountSwitch.ts:171`, `lib/storage/userArchive.ts:90`, `lib/storage/userArchive.ts:145`, `lib/sync/guardAccountSwitch.test.ts:135`, `lib/sync/guardAccountSwitch.test.ts:214`, `lib/sync/integration/account-switch.test.ts`.

### Requirement: Cloud reads and writes go through the data gateway

Every sync leg in the browser (cards, settings, streak, grade log, regional prefs, push count, reset,
delete) SHALL use the data client from `lib/db/client.ts`, which sends each query to `POST /api/db`
with the same query shapes the sync code sent to Supabase. The unload beacon and the Background Sync
replay SHALL keep `POST /api/sync`. The sync rules in this capability SHALL stay as they are: results,
error codes and structural-error handling reach the sync code unchanged.

#### Scenario: Parity with the old client

- **WHEN** `pullSession`, `pushSession`, `pushSingleCard`, the settings, streak and grade-log legs run against the D1 test database
- **THEN** they return what they returned against Postgres, including `"rejected"` for a `23514`

#### Scenario: Offline

- **WHEN** a pull runs with no connection
- **THEN** the client returns an error, `pullAndMerge` returns `"error"` and local state is unchanged

#### Scenario: Guest

- **WHEN** no user is signed in
- **THEN** no request reaches the gateway

#### Scenario: Superuser flag on

- **WHEN** any superuser flag is on during a sign-in pull
- **THEN** reads go through the gateway and no write is sent

#### Scenario: Two devices syncing

- **WHEN** a phone pushes a grade and a laptop pulls afterwards
- **THEN** the laptop merges the phone's row by the per-card merge rule, as before

Source (planned): design D5, `lib/db/client.ts`, `lib/sync/**`.

### Requirement: The settings merge runs in the Worker and keeps nulls

`merge_user_settings` SHALL run in the Worker: read the row, deep-merge the patch into the blob, set
`updated_at`, and write with a compare-and-swap on `updated_at`, retrying up to 5 times. A key whose
patch value is null SHALL be kept as null, as Postgres `jsonb_deep_merge` did, not dropped as SQLite's
`json_patch` would. The user id SHALL come from the session only.

#### Scenario: Null in a patch

- **WHEN** a patch sets a nested key to null
- **THEN** the stored blob holds that key with a null value

#### Scenario: Two devices push at once

- **WHEN** two devices patch different keys at the same moment
- **THEN** both patches land, the second after a retry

#### Scenario: Retries used up

- **WHEN** the compare-and-swap loses 5 times
- **THEN** the RPC returns an error, `pushSettings` returns false and the next save resends the keys

#### Scenario: No row yet

- **WHEN** a signed-in player with no `user_settings` row pushes a patch
- **THEN** a row is created holding the patch

Source (planned): design D3, `lib/db/rpc/mergeUserSettings.ts`; tests ported from the Postgres RPC
integration tests (task 3.3).

### Requirement: Sync cursors compare as instants

Every "newer" check on a sync cursor SHALL compare instants, never strings: `last_reset_at` against
`lastSeenResetAt`, and the `lastPullAt` and `lastSettingsPullAt` comparisons. Cursors stored before
the move hold PostgREST text, and D1 returns ISO 8601 with milliseconds and `Z`.

#### Scenario: First pull after the move to D1

- **WHEN** a device stored `lastSeenResetAt` as `2026-05-13T15:00:00.78+00:00` before the move and the
  pull reads `2026-05-13T15:00:00.780Z` from D1
- **THEN** local progress is kept, and cards and settings are not treated as newer for that reason

Source (planned): `lib/sync/pullAndMerge.ts:174`, `lib/sync/pullAndMerge.ts:624`,
`lib/sync/pullAndMerge.test.ts:741`.

### Requirement: A page stops saving and sending once the device is another account's

A page SHALL remember whose data it was built from. Once the recorded owner is a different account, its
saves and deletes through the storage helpers and its cloud requests SHALL do nothing, and it SHALL reload.
Queued grades SHALL name their owner when sent, so the server can refuse them.

#### Scenario: Practice left open in another tab

- **WHEN** user A has unsent grades in an open Practice tab and user B signs in in a second tab
- **THEN** A's tab reloads without sending or storing them, and they stay in A's archive

#### Scenario: A pull under way

- **WHEN** A's pull is waiting for the cloud while another tab switches to B
- **THEN** it saves nothing and leaves B as owner

#### Scenario: Before the switch is recorded

- **WHEN** A's tab sends its queue after B's session has begun but before the owner has changed
- **THEN** the server refuses it

Source (planned): `lib/sync/deviceOwner.ts`, `lib/sync/useSyncOnUnload.ts`, `app/api/sync/route.ts`; tests
`components/auth/accountSwitch.test.tsx`, `e2e/auth-real.spec.ts`.

### Requirement: Reset and account deletion name the account they mean

`reset_all_progress` and `delete_account` SHALL be sent with the user the page belongs to as `p_user_id`.
The server SHALL refuse them with 403 and code 42501 when that is not the session user, and SHALL still
accept a call that names nobody, from an older client.

#### Scenario: A tab left open under another account

- **WHEN** A's open tab asks for a reset and the browser's session is B's
- **THEN** nothing of B's is deleted and the reset reports `cloud-reset-failed`

Source (planned): `lib/db/gateway.ts`, `lib/sync/reset.ts`, `lib/sync/deleteAccount.ts`; tests
`lib/db/gateway.test.ts`, `lib/db/crossUser.test.ts`.

### Requirement: D1 performance indexes on card_reviews

The D1 schema SHALL maintain a partial index `card_reviews_user_due` on `(user_id, due_date) WHERE
hidden_since IS NULL` for due-card push queries and a composite index `card_reviews_user_updated` on
`(user_id, updated_at)` for incremental sync pulls.

#### Scenario: Fresh D1 migration creates both indexes

- **WHEN** all migrations in `db/d1/migrations/` are applied to a fresh SQLite/D1 database
- **THEN** both `card_reviews_user_due` and `card_reviews_user_updated` exist in `sqlite_master`

Source: `db/d1/migrations/0005_card_reviews_perf_indexes.sql`.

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
