## MODIFIED Requirements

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

## ADDED Requirements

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
