# local-data-and-backup Specification

## Purpose
Where Poké Memory keeps data on the device, and how that data is reset, archived on an account switch,
exported and restored, plus the review-history CSV and the plain-language privacy summary. This is the
baseline: current behaviour on `qa` at d2456f44, written from code and tests. It says what is true
today, not what should be. Where the behaviour looks wrong, the requirement says so and names the
issue; those lines are what a later change would MODIFY. Cloud merge, the sync queues and the service
worker's replay belong to `cloud-sync`, and are only touched where this capability calls them.

## Requirements

### Requirement: Storage keys come from one registry with stable strings (baseline)

Persistence modules SHALL take their main localStorage key strings from `lib/storage/keys.ts`, in the
form `poke-memory:<domain>[:<variant>][:v<n>]`, and those strings SHALL NOT change, because browsers
already hold data under them. The registry is not complete: some keys are declared where they are used.

#### Scenario: A pinned key

- **WHEN** the key test reads `KEY_REVIEW_SESSION`
- **THEN** it equals `poke-memory:review-session:v1` byte for byte

#### Scenario: A collapsible section's key

- **WHEN** Settings remembers that a section is open
- **THEN** it writes under `poke-memory:settings-section:`, a prefix the registry does not list

Evidence: `lib/storage/keys.ts:5-11`, `:17`, `:22`, `:32`; `lib/storage/keys.test.ts:31-71` pins 14 of
them. Declared elsewhere: `components/settings/CollapsibleSection.tsx:7`,
`components/review/ReviewSession.tsx:132`, `components/onboarding/PwaInstallNudge.tsx:12`.

### Requirement: The localStorage helpers never throw (baseline)

`readLocalStorage` SHALL return the fallback on the server, when the key is absent, or when reading or
parsing throws. `writeLocalStorage` and `writeLocalStorageRaw` SHALL do nothing on the server and SHALL
swallow serialise, quota and security errors, so a caller cannot tell that a write failed. With
`notify`, they SHALL dispatch a same-tab `storage` event only after a successful write.

#### Scenario: Malformed JSON

- **WHEN** the stored value makes `parse` throw
- **THEN** the caller gets the fallback and nothing propagates

#### Scenario: Storage full with notify on

- **WHEN** `setItem` throws a quota error and `notify` is true
- **THEN** the call returns normally and no `storage` event fires

Evidence: `lib/storage/readLocalStorage.ts:25-37`; `lib/storage/writeLocalStorage.ts:40-70`, `:81-105`;
`lib/storage/readLocalStorage.test.ts:77`, `:101`; `lib/storage/writeLocalStorage.test.ts:202`, `:219`,
`:250`.

### Requirement: One IndexedDB database at version 2 with two stores (baseline)

The app SHALL open the `poke-memory` database at version 2 with a `kv` store and an `offline-pack`
store. There are three openers, each with its own shared promise and upgrade handler: `openAppDb`,
`openOfflineDb` in `lib/pwa/offlineStore.ts`, and `openIdb` in the service worker. Each upgrade SHALL keep
existing `kv` data. `lib/pwa/offlineStore.ts` takes the version from `DB_VERSION`; `app/sw.ts` holds its
own copy, a constant that SHALL equal it.

#### Scenario: Upgrade from version 1

- **WHEN** a browser holding version 1 data opens the database
- **THEN** the `kv` values are still readable and `offline-pack` exists

#### Scenario: The offline store cannot open

- **WHEN** `openOfflineDb` fails
- **THEN** it resolves null and `idbAvailable` does not change

#### Scenario: Server render

- **WHEN** `openAppDb` is called with no `window`
- **THEN** it returns a promise that never settles

Evidence: `lib/idb/db.ts:9`, `:21-23`, `:29-49`; `lib/pwa/offlineStore.ts:55`, `:80-132`; `app/sw.ts:67-70`,
`:466-481`; `lib/idb/db.test.ts:67-85`, `:111`, `:142`.

### Requirement: Version conflicts close or wait, with no timeout (baseline)

A connection that blocks a newer version SHALL close and clear the shared promise. A connection blocked
by an older one SHALL log a warning and wait. The app's `openAppDb` has no timeout on that wait, so its
IndexedDB reads stay pending until the old connection closes. `openOfflineDb` behaves the same way. The
service worker's opener does time out.

#### Scenario: Another tab holds an older connection

- **WHEN** an upgrade is blocked by a connection elsewhere
- **THEN** a warning is logged and the open stays pending until that connection closes

Evidence: `lib/idb/db.ts:50-64`; `lib/pwa/offlineStore.ts:99-119`; `app/sw.ts:452-465`.

### Requirement: An IndexedDB failure turns off that record until the next page load

`idbGet`, `idbSet` and `idbDelete` SHALL never throw. When one fails they SHALL log a warning and turn
IndexedDB off for that key only, or for every key when the database cannot be opened. Later calls for it
SHALL do nothing (`idbGet` returns null) until the page reloads. A non-string value in `kv` SHALL read
as null. `idbTryGet`, `idbTrySet` and `idbTryDelete` SHALL try even when it is off and report the result.

#### Scenario: A read fails once

- **WHEN** `db.get` throws
- **THEN** `idbGet` returns null, `isIdbAvailable` is false for that key, the next `idbGet` for it does not touch the database, and other keys still work

Evidence: `lib/idb/db.ts:65-70`, `:81-115`; `lib/idb/db.test.ts:272-284`, `:314-327`, `:357-369`,
`:398-403`.

### Requirement: Session and grade log move from localStorage to IndexedDB once (baseline)

On each load `IdbMigration` SHALL call `migrateFromLocalStorage`. When `migration_done_v1` is not set,
one transaction SHALL set it and copy the review session and grade log into `kv`, and the localStorage
copies SHALL be removed only after that transaction commits. When the flag is set it SHALL do nothing. A
failure SHALL log a warning and turn IndexedDB off.

#### Scenario: Two tabs race

- **WHEN** the flag appears between the first check and the transaction
- **THEN** the transaction aborts and the data is left as it was

#### Scenario: Second load

- **WHEN** the flag is already true and localStorage holds a session
- **THEN** nothing is copied and IndexedDB keeps its value

Evidence: `components/IdbMigration.tsx:11-14`; `lib/idb/db.ts:135`, `:148-193`;
`lib/idb/db.test.ts:491-529`, `:551`.

### Requirement: The session and grade log are read from IndexedDB first (baseline)

`loadSession` and `loadGradeLog` SHALL read IndexedDB while available; `loadSession` SHALL read
localStorage only when IndexedDB is off or empty, while `loadGradeLog` SHALL reconcile any localStorage
fallback copy with IndexedDB. `saveSession` and grade-log writes SHALL fall back to localStorage when
IndexedDB is off or a write fails, preserving prior history. The localStorage grade log SHALL be
trimmed oldest-first to 4.5 MB, keeping at least 100 entries.

#### Scenario: Offline guest, normal load

- **WHEN** a guest opens the app with no network and IndexedDB holds a session
- **THEN** the session loads from IndexedDB

#### Scenario: A save during an IndexedDB failure, then a reload

- **WHEN** one card is saved to IndexedDB, a failed write sends a two-card save to localStorage, and the page reloads
- **THEN** `saveSession` returned ok and `loadSession` returns the one-card IndexedDB copy (run against fake-indexeddb, recorded in #2236)

#### Scenario: A grade whose IndexedDB write fails

- **WHEN** `appendGradeEntry`, `removeGradeEntry` or `saveGradeLog` hits a failing IndexedDB write
- **THEN** the write falls back to localStorage preserving prior IndexedDB history, deletion tombstones, and authoritative replacements so both the same page and a subsequent reload keep newer writes and never resurrect undone or replaced entries; if localStorage also fails, `appendGradeEntry` returns `null` and no grade-log change event fires

#### Scenario: Concurrent second-tab fallback append during IndexedDB commit

- **WHEN** a second tab appends to a localStorage fallback (either an ordinary non-authoritative fallback or an authoritative fallback from an earlier failed replacement) between another tab reading its fallback snapshot and committing its IndexedDB append or undo
- **THEN** both the committing tab's append or deletion and the second tab's concurrent fallback append are reconciled and preserved across reload without resurrecting undone or replaced entries

Looks wrong: #2236 (localStorage session writes made while IndexedDB is off are not read back after a
reload once IndexedDB holds a value, and nothing merges them).

Evidence: `lib/review/persistence.ts:297-324`, `:436-465`; `lib/gradelog/fallback.ts`,
`lib/gradelog/persistence.ts`, `lib/gradelog/persistence.test.ts`, `lib/gradelog/fallback.test.ts`.

### Requirement: A failed session save shows the storage banner (baseline)

During review, `ReviewSession` SHALL pass each `saveSession` result to `useStorageQuota`. Any failed result
SHALL show a dismissible banner saying storage is full, whether the reason was `quota` or `unknown`, and
the next successful save SHALL hide it. Grade-log and settings write failures do not show it.

#### Scenario: A write fails for another reason

- **WHEN** `saveSession` returns `{ ok: false, reason: "unknown" }`
- **THEN** the banner shows the same storage-full message

Evidence: `lib/review/useStorageQuota.ts:12-22`; `components/review/StorageQuotaBanner.tsx:10-19`;
`components/review/ReviewSession.tsx:1036`, `:1309`; `messages/en.json:646`.

### Requirement: The app asks the browser to keep its storage (baseline)

On load, where the Storage API is present, the app SHALL check `navigator.storage.persisted()`, call
`persist()` if it is false, and write `poke-memory:storage-persist-requested:v1` once persistence is held.
A refusal is not recorded, so the next load asks again. A rejected promise SHALL be ignored.

#### Scenario: Browser refuses

- **WHEN** `persist()` resolves false
- **THEN** no key is written and the next load asks again

Evidence: `app/layout.tsx:256`; `components/pwa/StoragePersistenceRequester.tsx:15-18`;
`lib/pwa/usePersistentStorage.ts:23-61`; `lib/storage/keys.ts:113`.

### Requirement: A local reset clears progress but keeps the settings keys and archives (baseline)

`clearLocalProgress` SHALL atomically delete the IndexedDB session, grade log, migration flag and
pending-grade queue first (even after earlier IDB failures, retrying once and reconnecting on success).
If both attempts fail, it SHALL preserve ownership and localStorage and throw. Otherwise it SHALL clear
`poke-memory:` keys except `settings:` and `user-archive:`, keep owner if `keepOwner` is set, and fire
same-tab `storage` events; localStorage errors SHALL NOT block those events.

#### Scenario: Shared device
- **WHEN** a reset runs and another account's archive is on the device
- **THEN** that archive remains

#### Scenario: Who owns what comes next
- **WHEN** a signed-in user resets, or a pull applies their reset from another device
- **THEN** the device is still theirs; after a guest's reset it is nobody's

#### Scenario: Device-level keys go too
- **WHEN** a reset runs with the superuser unlock and a remembered Settings section stored
- **THEN** both are removed, because only the two prefixes are spared

#### Scenario: Offline download
- **WHEN** a reset runs after an offline download
- **THEN** the download date and manifest keys are removed and the files stay in `offline-pack`

#### Scenario: Reset after an IndexedDB failure
- **WHEN** a reset runs on a page where IndexedDB has turned off (per-key or globally), and the page reloads
- **THEN** all four IndexedDB progress keys are deleted and remain absent after reload

#### Scenario: Both IndexedDB deletion attempts fail
- **WHEN** both `idbTryDelete` attempts fail during a reset or account deletion (from Settings or the error boundary) and the page reloads
- **THEN** `clearLocalProgress` rejects, callers surface a localised failure message instead of reporting success or leaking English, and device ownership and localStorage remain intact alongside any surviving IndexedDB data

#### Scenario: Open pages update
- **WHEN** a reset finishes with Stats or Pasture subscribed
- **THEN** they receive `storage` events for both keys and show the empty state without a reload

#### Scenario: Queued grades at a reset
- **WHEN** a reset runs with grades in the pending-grade queue
- **THEN** the queue is in neither localStorage nor IndexedDB

#### Scenario: App closed with a sync tag still registered
- **WHEN** Background Sync fires after a reset
- **THEN** the service worker finds an empty queue and sends nothing

### Requirement: Reset order depends on who is signed in (baseline)

Settings SHALL do nothing on reset while a superuser flag is on. For a signed-in user it SHALL reset the
cloud first and SHALL leave local data alone if that fails. For a guest it SHALL call
`clearLocalProgress`. The dialog needs the word RESET typed, and its failure message is English only. The
error screen SHALL offer "reset local data" only once auth has settled and the user is a guest. A pull
that sees a reset made on another device SHALL also run `clearLocalProgress`.

#### Scenario: Cloud reset fails

- **WHEN** a signed-in reset cannot reach the cloud
- **THEN** an error is raised and local data is unchanged

#### Scenario: Superuser flag on

- **WHEN** a superuser flag is on and the user confirms a reset
- **THEN** nothing is cleared

#### Scenario: Error screen

- **WHEN** a guest confirms "reset local data", or a signed-in user reaches the screen
- **THEN** the guest's `clearLocalProgress` runs and the page reloads, and the signed-in user sees a hint instead

Evidence: `app/settings/page.tsx:678-689`; `components/settings/ResetProgressDialog.tsx:42-48`;
`lib/sync/reset.ts:50-56`; `lib/sync/pullAndMerge.ts:179`; `app/error.tsx:59-63`, `:128-139`.

### Requirement: A reset from Settings also clears progress-linked settings (baseline)

After a successful reset, Settings SHALL clear `favouriteTheme`, `priorityNewSpeciesIds`,
`favouriteThemeOfferedForId` and `learnFirstAskedSpeciesIds`, keep the favourite and hearts, and return to
`/`. For a signed-in user that settings save also goes to the cloud. The error screen and a pulled reset do
not run this step.

#### Scenario: Learn-first list

- **WHEN** a guest resets from Settings with a learn-first list stored
- **THEN** the list is emptied, while a reset from the error screen leaves it

Evidence: `app/settings/page.tsx:686-688`; `lib/favourite/favourite.ts:78-91`;
`components/sync/AutoSyncOnChange.tsx:54-66`.

### Requirement: Account deletion clears all local keys, for every account (baseline)

Settings SHALL do nothing on account deletion while a superuser flag is on or for a guest, and the dialog
needs the word DELETE typed. `deleteAccountEverywhere` SHALL delete the cloud account first and SHALL leave
local data alone if that fails. On success it SHALL run `clearLocalProgress`, then remove every
`poke-memory:*` localStorage key, including settings, and Settings SHALL then sign the user out. The
failure message is English only.

#### Scenario: Cloud deletion fails

- **WHEN** the `delete_account` call fails
- **THEN** the result is `cloud-delete-failed` and local data is unchanged

#### Scenario: Shared device

- **WHEN** one account is deleted and another account's archive is on the device
- **THEN** that archive is removed

Looks wrong (#2237): that sweep also removes other accounts' archives on the device.

Evidence: `app/settings/page.tsx:691-702`; `components/settings/DeleteAccountDialog.tsx:51-65`;
`lib/sync/deleteAccount.ts:41-57`, `:77-88`; `lib/storage/keys.ts:261-262`;
`lib/sync/deleteAccount.test.ts:82`, `:100`.

### Requirement: Sign-out leaves local data on the device (baseline)

`signOut` SHALL end the session and redirect to `/`, and SHALL NOT clear local data or the recorded
owner, so the app carries on with that data as a guest and the owner stays recorded for the next sign-in.

#### Scenario: Same user returns

- **WHEN** a user signs out and the same user signs back in
- **THEN** `guardAccountSwitch` finds them as the owner and does nothing

Evidence: planned `lib/auth/actions.ts`; `components/auth/AuthButton.tsx:61`;
`lib/sync/guardAccountSwitch.ts:109-117`.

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

### Requirement: The archive is one localStorage value per user (baseline)

`archiveUserData` SHALL write one JSON blob (`v: 1`, `ls`, `idb`) under `poke-memory:user-archive:<userId>`,
holding the per-user localStorage keys, MT-banner and held-grade keys, and the IndexedDB session, grade log
and pending queue. When localStorage refuses it, it SHALL go to IndexedDB under the same key. It SHALL
report failure when a value cannot be read or the blob fits nowhere. Erasing an account SHALL delete it.

#### Scenario: Quota error

- **WHEN** the archive does not fit in localStorage
- **THEN** it is written to IndexedDB and any older one in localStorage is removed

#### Scenario: IndexedDB does not open

- **WHEN** the browser has IndexedDB and it cannot be opened twice running
- **THEN** archiving reports failure, because the cards may still be there; a browser with no IndexedDB archives localStorage alone

#### Scenario: Two devices

- **WHEN** a user archived on one device signs in on another
- **THEN** that archive is not available there, because it exists only on the first device

Evidence: `lib/storage/keys.ts:263-268`; `lib/storage/userArchive.ts:19-22`, `:52-72`, `:90-132`;
`lib/storage/userArchive.test.ts:92-167`.

### Requirement: Restoring an archive consumes it (baseline)

`restoreUserData` SHALL read localStorage then IndexedDB, ignore malformed blobs, and mark IndexedDB
pending-queue write failures incomplete. `guardAccountSwitch` SHALL drop completed archives and
serialise hinted retries with switches via `whenNoSwitch`, merging keys atomically with ownership
rechecks and fail-closed read errors. `archiveUserData` SHALL check IndexedDB before replacement
even without a hint and abort on read errors.

#### Scenario: Returning user

- **WHEN** a user with an archive signs back in
- **THEN** their keys are restored, the archive is gone and subscribers are told

#### Scenario: A key does not fit

- **WHEN** one key cannot be written during restore, storage later frees up, and `guardAccountSwitch` runs on the next load for that owner
- **THEN** the other keys are restored, the archive stays, and the next load merges the un-restored keys cleanly and drops the archive

#### Scenario: Wrong version tag

- **WHEN** the blob's `v` is not 1
- **THEN** a warning is logged and the blob stays where it is

#### Scenario: Switching out before a partial restore is retried

- **WHEN** a partial restore left `KEY_PENDING_GRADE_QUEUE` in the archive and the account switches out again after grading another card
- **THEN** `archiveUserData` merges the leftover archive into the new snapshot so both unsent cards are preserved

#### Scenario: Retrying a leftover archived session over newer grades

- **WHEN** a leftover archive holds an older copy of card 1 and an unsent copy of card 7 while the device already holds a newer copy of card 1
- **THEN** `retryPendingArchiveRestore` keeps the newer card 1, restores card 7, queues card 7 in `KEY_PENDING_GRADE_QUEUE`, and drops the archive

#### Scenario: IndexedDB pending-queue write fails on restore

- **WHEN** `idbTryPut` fails for `KEY_PENDING_GRADE_QUEUE` during `restoreUserData`
- **THEN** `restoreUserData` returns `false` so the archive is retained for retry

#### Scenario: Account switches A to B during a hinted archive retry

- **WHEN** user A's hinted archive retry is paused after reading the archive or inside `idbTryUpdate` and another tab switches ownership to user B
- **THEN** `guardAccountSwitch` serialises hinted retries with `whenNoSwitch`, `retryPendingArchiveRestore` aborts without writing or queuing A's grades under B, and A's archive stays intact

#### Scenario: IndexedDB read fails during archive retry or archive replacement

- **WHEN** reading an IndexedDB archive or live key fails during `retryPendingArchiveRestore` or `archiveUserData` (including when quota prevented saving `archiveRestorePending`)
- **THEN** the operation fails closed without clearing `archiveRestorePending`, overwriting newer grades, or replacing an unreadable leftover archive

#### Scenario: Malformed card state objects in archived queue or session

- **WHEN** `mergeArchiveValue` or `extractAheadArchivedCards` encounters a card whose `state` is `{}` or has non-numeric `reps`/`lapses` or invalid non-ISO `lastReview`/`firstSeen`/`dueDate`, or when an archived monotonic key is `"{}"` with no live value present
- **THEN** the malformed entry is rejected before early return and comparison so it never returns `"{}"` verbatim, never beats a valid unreviewed card, and never enters the pending queue

#### Scenario: IndexedDB-only archive survives exhausted localStorage across reload

- **WHEN** an IndexedDB-only archive fails to restore because exhausted `localStorage` rejects both the pending-queue write and the `archiveRestorePending` hint write, and `guardAccountSwitch` runs on the next reload
- **THEN** `hasPendingArchive` detects the archive directly in IndexedDB independent of `localStorage`, retries and restores the queue and session, and drops the archive

#### Scenario: IDB-only pending row and ahead session card reconciled before archive deletion

- **WHEN** a leftover archive holds pending row A only in IndexedDB and an ahead session card B in `KEY_REVIEW_SESSION`, or an initial-switch archive holds row A in IndexedDB and row B in `localStorage` `KEY_PENDING_GRADE_QUEUE`
- **THEN** both row A and row B are reconciled into both `localStorage` and IndexedDB pending queues before `dropArchive` runs (retaining the archive if either write fails), so both survive reload and push to cloud

#### Scenario: Seeded archive merge invariants

- **WHEN** 250 deterministic seeded archive pairs are merged via `mergeArchiveBlobs`
- **THEN** no reviewed card, streak date, or grade-log entry from either side is lost or regressed, and existing current scalar settings are preserved

Source: `lib/idb/db.ts` (`idbTryUpdate`), `lib/storage/archiveMerge.ts`, `lib/storage/userArchive.ts`, `lib/sync/guardAccountSwitch.ts`, `lib/storage/userArchive.test.ts`, `lib/sync/unsentGradesRetry.invariant.test.ts`.

### Requirement: The JSON backup holds cards, limits and settings only (baseline)

`exportProgress` SHALL download `poke-memory-backup-<date>.json` with `version` 1, `exportedAt`, `cards`,
`limits` and `settings`, for guests and signed-in users, from local data with no network call. It SHALL
use an empty card list and default limits when no session loads. The grade log, streak, daily summary and
sync state are not in the file.

#### Scenario: Offline export

- **WHEN** a guest with no network presses Export
- **THEN** the file downloads from local data

#### Scenario: No saved session

- **WHEN** `loadSession` returns null
- **THEN** the file has an empty `cards` array and default limits

Evidence: `lib/backup/io.ts:35-61`; `lib/backup/schema.ts:6-14`; `app/settings/page.tsx:1929-1935`;
`lib/backup/io.test.ts:348-372`; `e2e/backup.spec.ts:87`.

### Requirement: A backup file must match the schema (baseline)

`isBackupFile` SHALL require `version` 1, a string `exportedAt`, a `cards` array of base-shaped cards,
`limits.name` and `limits.evolution` with numeric per-day limits, and the five numeric core settings.
`limits.reverse` and other settings are optional. `validateBackup` SHALL call unreadable or
malformed files, and a file holding one card twice in one locale, not a valid backup, and SHALL name a
`version` that is present and not 1. A failed check SHALL write nothing.

#### Scenario: Newer version

- **WHEN** the file has `version: 2`
- **THEN** the error is "Backup version 2 isn't supported."

#### Scenario: Two copies of one card

- **WHEN** the file holds one card twice in one locale, with no locale read as English
- **THEN** the error is "This file isn't a valid poke-memory backup."; the same species in two locales is accepted

#### Scenario: Missing version

- **WHEN** the file has no `version`
- **THEN** the error is "This file isn't a valid poke-memory backup."

Evidence: `lib/backup/schema.ts:34-74`; `lib/backup/io.ts:63-85`; `lib/backup/schema.test.ts:38-426`;
`lib/backup/io.test.ts:437-472`.

### Requirement: Card ids are checked against part of the seed (baseline)

With the seed loaded, `validateBackup` SHALL refuse a file holding a card whose id is not a name id, a
forward edge id or a reverse name id. With the seed not loaded the check SHALL be skipped, despite the
comment saying it falls through to the error path.

#### Scenario: Unknown id

- **WHEN** the seed is loaded and a card has id 9999
- **THEN** the error is "This file isn't a valid poke-memory backup."

#### Scenario: An exported cry or reverse-evolution card

- **WHEN** the seed is loaded and the file holds a card with id 3000001 or 2500001
- **THEN** the same error is returned (run against the real seed, recorded in #2234)

Looks wrong (#2234): reverse-evolution and cry ids are not in the set, so a backup the app exported with
those cards is refused. Legacy-range evolution ids are refused the same way, so a real legacy card, whose
shape the schema accepts, cannot get through when the seed is loaded.

Evidence: `lib/backup/io.ts:12-27`, `:87-92`; `lib/pokemon/seed-constants.ts:9-27`;
`lib/review/session.ts:197-206`, `:220-232`; `lib/backup/io.test.ts:425`, `:454`.

### Requirement: A guest or superuser restore replaces the session and settings, then reloads

After a file validates, Settings SHALL ask for confirmation. For a guest, or with a superuser flag on,
on yes `applyBackup` SHALL save both and the page SHALL reload; if either save fails, nothing changes and
an error shows. This device's own `appVisitCount` and active language SHALL stay. Each card's
`state.stepStartedAt` SHALL become null. It does not merge, or touch the grade log, streak, pending
queue, sync status or cloud. Anyone else signed in takes the signed-in restore.

#### Scenario: Confirmed guest restore

- **WHEN** a guest confirms a valid backup
- **THEN** session and settings are replaced, card steps restart, and the page reloads

#### Scenario: Storage full

- **WHEN** the cards or the settings cannot be saved, or IndexedDB refuses the cards while localStorage would take them
- **THEN** cards and settings are as they were, the page does not reload, and it says the backup could not be saved, in the player's language

#### Scenario: Carrying on after a failed restore

- **WHEN** a restore fails and the player grades a card or tries again on the open page, then reloads
- **THEN** the grade is kept, or the second restore's cards and settings are both there

#### Scenario: Backup from another device

- **WHEN** the file holds another device's visit count and active language
- **THEN** this device keeps its own, and learns the languages in the file; on a fresh browser the active language is therefore English until the player picks another

#### Scenario: Signed-in restore with different settings

- **WHEN** a signed-in user with no superuser flag on confirms a backup whose settings differ from the last pushed ones
- **THEN** this replace does not run: the signed-in restore leaves settings alone, so nothing is pushed for them

#### Scenario: Card with no name

- **WHEN** a valid file holds a name card with no `name` or `spriteUrl`, and is applied over three saved cards
- **THEN** `validateBackup` passes and the next `loadSession` returns null (run against fake-indexeddb, recorded in #2235)

#### Scenario: Non-English locale

- **WHEN** a Japanese-locale user imports a bad file
- **THEN** the error shows in English

#### Scenario: Superuser flag on

- **WHEN** a signed-in person with a superuser flag on confirms a valid backup
- **THEN** it behaves as a guest restore, with the guest confirmation, and writes nothing to the cloud

Looks wrong: #2235 (a file can pass
validation and then make the session unreadable), #2238 (errors and the guest dialog are English only).

Evidence: `app/settings/page.tsx` (`handleImport`); `lib/backup/io.ts:94-118`;
`lib/backup/schema.ts:16-22`; `lib/review/persistence.ts:32-53`, `:269-271`, `:338-358`;
`lib/settings/persistence.ts:1161-1179`; `lib/backup/io.test.ts:404`, `:472`, `:479`;
`e2e/backup.spec.ts:126`, `:196`; `app/settings/page.test.tsx` "SettingsPage - backup restore (#2218)".

### Requirement: The CSV holds every grade_log row in order (baseline)

The route SHALL read the user's `grade_log` rows 1,000 at a time until a short page, ordered by
`entry_date` then `occurred_at`, and one failed page SHALL fail the whole export. It covers `grade_log`
only: no settings, card state or streak.

#### Scenario: More than 1,000 rows

- **WHEN** a user has 2,500 rows
- **THEN** three pages are read and the CSV has all 2,500 rows

Evidence: `app/api/export/route.ts:114-141`; `lib/sync/paginatedFetch.ts:31-52`.

### Requirement: The CSV format (baseline)

The body SHALL start with a UTF-8 byte order mark, use CRLF line ends and the header
`date,pokemon,card_type,grade,grade_label`, and quote fields per RFC 4180. `pokemon` SHALL be the display
name, `From -> To` for edges with the numeric id for a species not in the seed, the `subject_key` when it
cannot be parsed, and empty when it is null. An unknown grade SHALL show its number as the label. The
response SHALL be a `no-store` CSV attachment named `poke-memory-reviews-<UTC date>.csv`.

#### Scenario: Date column

- **WHEN** a review was graded late in the evening in a timezone ahead of or behind UTC
- **THEN** `date` is the stored `entry_date`, the day in the user's timezone, not UTC as the route's header comment says

#### Scenario: Evolution row

- **WHEN** a row has card type `evolution-edge` or `reverse-evolution-edge`
- **THEN** the line shows `From -> To`, then `evolution` or `reverse-evolution`, then the grade and its label

#### Scenario: Grade labels

- **WHEN** a row has grade 1, 2, 4 or 5
- **THEN** `grade_label` is Again, Hard, Good or Easy

#### Scenario: No rows

- **WHEN** the user has no reviews
- **THEN** the CSV holds the byte order mark and header only

Evidence: `app/api/export/route.ts:11`, `:39-66`, `:69-79`, `:90-95`, `:143-190`;
`components/review/ReviewSession.tsx:2640`, `:2977`; `lib/sync/gradeLog.ts:42`;
`app/api/export/route.test.tsx:133-151`, `:161-236`, `:256-295`.

### Requirement: The privacy page shows a plain-language summary (baseline)

`ChildFriendlySummary` SHALL render a labelled section with six translated list items, bold labels, and
links to `/settings#backup-heading` and `/settings#danger-zone-heading`, both of which exist and open
their collapsed section.

#### Scenario: Non-English locale

- **WHEN** the page is shown in Japanese
- **THEN** the heading and items are in Japanese

#### Scenario: Export link

- **WHEN** a reader follows "export your progress"
- **THEN** they land on `/settings#backup-heading`

Looks wrong (#2240): item 3 says nothing beyond card progress is saved and that we do not know the
user's name, while settings go to the cloud and a sign-in handle is shown on Journey.

Evidence: `components/privacy/ChildFriendlySummary.tsx:5-55`; `app/privacy/page.tsx:44`;
`app/settings/page.tsx:312`, `:318`, `:1924`, `:2227`; `messages/en.json:1262`;
`components/privacy/ChildFriendlySummary.test.tsx:187-213`, `:234-281`; `e2e/privacy.spec.ts:45-56`.

### Requirement: A signed-in restore only moves cards forward

For a signed-in person with no superuser flag on, a restore SHALL pull the account's cards first and
use a backup card only when it is further on than both the cloud and this device. "Further on" SHALL
mean the regression trigger would accept the write and a guarded field differs. Other copies SHALL be
kept. Further-on backup cards that carry a review SHALL be pushed to the cloud, and an older queued
copy of a pushed card SHALL leave the pending queue. The cloud SHALL NOT go down.

#### Scenario: Backup older than the account

- **WHEN** the cloud holds a card at reps 9, the backup holds it at reps 4, and this device has no copy
- **THEN** the cloud row is unchanged and this device holds the reps 9 copy

#### Scenario: Backup older than the account, device already behind

- **WHEN** the cloud holds a card at reps 9, the backup holds it at reps 4, and this device holds reps 4
- **THEN** the cloud row is unchanged and this device keeps its copy; a later pull brings reps 9 only if the row changed since this device's last pull

#### Scenario: Next grade after an older backup

- **WHEN** a person restores an older backup, the app pulls, and they grade that card
- **THEN** the grade reaches the cloud

#### Scenario: Backup ahead of the account

- **WHEN** the backup holds a card further on than the cloud
- **THEN** the cloud moves to that copy and this device holds it

#### Scenario: Two devices syncing

- **WHEN** a restore moves a card forward and another device then pulls
- **THEN** the other device gets the restored card

#### Scenario: Card the cloud has not seen

- **WHEN** the backup holds a reviewed card with no cloud row
- **THEN** the row is added to the cloud

#### Scenario: Grade waiting to sync

- **WHEN** this device holds a grade still in the pending queue and the backup's copy is older
- **THEN** this device keeps the grade, the queue keeps it, and it still reaches the cloud

#### Scenario: Queued copy overtaken by the backup

- **WHEN** the pending queue holds an older copy of a card the restore pushes, and the push succeeds
- **THEN** that copy leaves the queue and other queued grades stay

#### Scenario: Offline

- **WHEN** the pull fails
- **THEN** nothing changes on this device or in the cloud, and Settings says nothing was restored

#### Scenario: Last reset cannot be read

- **WHEN** the card pull succeeds but the read of the account's last reset fails
- **THEN** nothing changes on this device or in the cloud, and Settings says nothing was restored

#### Scenario: App closed after a failed push

- **WHEN** the pull succeeds, the push fails and the page reloads
- **THEN** this device holds the restored cards and they stay in the pending queue for the normal retry

#### Scenario: A non-English locale

- **WHEN** the backup holds a card for a Japanese-language enrolment
- **THEN** it is matched by card type, subject and locale, so the English row is not touched

### Requirement: Cards from before the last reset stay out

A signed-in restore SHALL leave out a backup card whose first seen or last review date is before the
account's last reset, because the database refuses it on every push.

#### Scenario: Restore after a reset

- **WHEN** a person resets all progress and then restores a backup from before the reset
- **THEN** the card is not restored, so this device and the cloud both hold no progress for it

### Requirement: Future-dated cards stay out

A signed-in restore SHALL leave out a backup card whose first seen or last review date is after
tomorrow in UTC, the furthest ahead any timezone's today can be. Nothing in the database caps
`last_review`, so such a card in the cloud would make the regression trigger refuse every real grade of
it until that date.

#### Scenario: Backup from a device with a wrong clock

- **WHEN** a signed-in person restores a backup holding a card last reviewed on 2099-01-01
- **THEN** the card is neither saved on this device nor pushed, and the other cards restore as usual

### Requirement: A signed-in restore leaves settings and limits alone

A signed-in restore SHALL NOT change settings, and SHALL keep this device's daily limits; the backup's
limits are used only on a device with no saved session.

#### Scenario: Older settings in the backup

- **WHEN** a signed-in person restores a backup holding older settings
- **THEN** settings are unchanged and later settings saves still sync

#### Scenario: Fresh device

- **WHEN** a signed-in person restores a backup on a device with no saved session
- **THEN** the backup's daily limits are saved with the cards

### Requirement: Settings says what a signed-in restore does

Settings SHALL describe the signed-in restore in its description and confirmation, in every locale,
and SHALL show an error when a restore could not run, naming the account when a read failed and this
device when the save failed.

#### Scenario: Confirmation in a non-English locale

- **WHEN** a signed-in person using Japanese imports a valid backup
- **THEN** the confirmation is the catalogue's Japanese `importConfirmSignedIn` string

#### Scenario: Account could not be reached

- **WHEN** a signed-in restore fails because a read failed
- **THEN** Settings shows `importFailedSignedIn` and does not reload

#### Scenario: Device storage full

- **WHEN** a signed-in restore fails because this device could not save the session
- **THEN** Settings shows `importSaveFailedSignedIn`, not the connection message, and does not reload

### Requirement: The review-history CSV is for signed-in users only

`GET /api/export` SHALL answer 401 without a session, including when reading the session errors, and 503
`service_unavailable` when a D1 read fails. Settings SHALL show the download link to signed-in users
only, as a plain link with no error handling, so a failure produces no message in the app. The service
worker SHALL NOT cache it, so it needs a network connection.

#### Scenario: Guest calls the route

- **WHEN** a request arrives with no session
- **THEN** the answer is 401 and no rows are read

#### Scenario: Database read fails

- **WHEN** the `grade_log` read errors
- **THEN** the answer is 503

#### Scenario: Two users

- **WHEN** user B downloads the CSV
- **THEN** it holds only B's rows

#### Scenario: Offline

- **WHEN** a signed-in player presses the link with no connection
- **THEN** the download fails and the app shows no message

Source (planned): `app/api/export/route.ts`, `lib/auth/requireAuth.ts`, `lib/db/scope.ts`;
`app/settings/page.tsx:1939-1954`, `lib/pwa/cacheStrategy.ts:121-130`; tests
`app/api/export/route.test.tsx`, `e2e/settings.spec.ts:462`.

### Requirement: The privacy notice names Cloudflare as the place data is held

The privacy notice and terms SHALL name Cloudflare (hosting, the database in the EU, backups, page-view
analytics) where they named Supabase and Vercel, SHALL describe the scope helper where they described
row-level security, and SHALL give the new session cookie's name. Sentry's entry SHALL be unchanged.
`docs/dpia.md` and `docs/cookies-pecr.md` SHALL say the same. The notice stays English only.

#### Scenario: Reading the notice

- **WHEN** anyone opens the privacy notice
- **THEN** it names Cloudflare as host and database, and does not name Supabase or Vercel as a current processor

#### Scenario: Japanese locale

- **WHEN** the app language is `ja`
- **THEN** the notice is in English, as today

#### Scenario: Cookie section

- **WHEN** a reader looks up the sign-in cookie
- **THEN** the notice gives Better Auth's session cookie name in place of the Supabase one

Source (planned): `app/privacy/page.tsx`, `app/terms/page.tsx:119`, `docs/dpia.md`,
`docs/cookies-pecr.md`; test `app/privacy/page.test.tsx`.

### Requirement: A failed read never passes for an empty device

Sign-in and a background pull SHALL read the session twice before calling it absent. Where the page has
already fallen back to localStorage and IndexedDB holds reviewed cards that copy lacks, they and a
replacement save SHALL change nothing. A record that cannot be read at all SHALL NOT stop them: reads and
saves use localStorage, and the record is left as it is. Only sign-in and a refused save SHALL turn
IndexedDB back on, as Practice may be showing a stand-in session.

#### Scenario: One read fails at sign-in

- **WHEN** a guest with reviews signs in and the first read of the session fails
- **THEN** the second read finds the cards and the choice is offered

#### Scenario: A restore after the page fell back

- **WHEN** an earlier read failed, the session is readable again, and the player restores a backup
- **THEN** the first try changes nothing, and the second keeps this device's cards, pushed or not

#### Scenario: Practice built a fresh session after a failed read

- **WHEN** localStorage holds that fresh session, IndexedDB holds the real one, and a restore runs
- **THEN** the restore is refused and the real cards stay

#### Scenario: The session record can never be read

- **WHEN** every read of the record fails
- **THEN** sign-in, a background pull and each kind of restore still complete, using localStorage on this load and later ones, and nothing is written to the record

#### Scenario: An unreadable record becomes readable

- **WHEN** a later load can read the record again
- **THEN** its reviewed cards are back, and the next pull adds the cloud's

#### Scenario: A browser with no IndexedDB

- **WHEN** the database cannot be opened twice running
- **THEN** localStorage is read, and an empty one does mean a new device

Source: `lib/review/persistence.ts` (`readSession`, `replaceSession`), `lib/idb/db.ts` (`idbTryGet`), `components/sync/replaceLocalFlows.test.tsx`.

### Requirement: Aborted IndexedDB transactions never leak unhandled rejections

Every `idb`-wrapped transaction opened in `lib/idb/db.ts` (the `upgrade` transaction in `openAppDb`, the
`readonly` transaction in `idbReadKey`, and the `readwrite` transactions in `migrateFromLocalStorage` and
`idbTryDelete`) SHALL attach a rejection handler to `tx.done` immediately after the transaction is
created, before any operation can throw or call `tx.abort()`. `openAppDb` SHALL guard creation of `kv`
with `!db.objectStoreNames.contains(STORE_KV)`, matching `offline-pack`.

#### Scenario: Concurrent localStorage migrations race on the flag

- **WHEN** two calls to `migrateFromLocalStorage` overlap on a fresh database so the second sees `migration_done_v1 === true` inside its transaction and calls `tx.abort()`
- **THEN** both calls resolve without throwing, zero `unhandledRejection` events fire, and the first migration's data stays intact in IndexedDB

#### Scenario: Upgrade callback throws during openAppDb

- **WHEN** an exception is thrown inside `openAppDb`'s `upgrade` callback (causing the browser to abort the `versionchange` transaction)
- **THEN** `openAppDb` rejects to its caller, `isIdbAvailable()` becomes false, and zero `unhandledRejection` events fire from the upgrade transaction's `done` promise

#### Scenario: Readonly transaction aborts during idbGet or idbTryGet

- **WHEN** the browser aborts an in-flight `readonly` transaction inside `idbGet` or `idbTryGet`
- **THEN** `idbGet` returns `null` and disables only that key (and `idbTryGet` retries and reports `status: "failed"` on repeated failure), and zero `unhandledRejection` events fire

#### Scenario: Seeded sequences of reads, writes, migrations, and transaction aborts

- **WHEN** hundreds of deterministic seeded sequences interleave `idbGet`, `idbSet`, `idbTryGet`, `idbTrySet`, `idbDelete`, `idbTryDelete`, concurrent `migrateFromLocalStorage`, and injected transaction aborts or upgrade throws
- **THEN** zero `unhandledRejection` events fire across every sequence and committed values are never corrupted by an aborted read or racing migration

Source: `lib/idb/db.ts` (`openAppDb`, `idbReadKey`, `migrateFromLocalStorage`), `lib/idb/db.test.ts`, `lib/idb/db.invariant.test.ts`.

### Requirement: IndexedDB reads require transaction completion before returning

`idbReadKey` in `lib/idb/db.ts` SHALL attach `done.catch(() => {})` immediately when opening the
`readonly` transaction and SHALL await both `tx.store.get(key)` and `done` before returning the read
value. If `tx.done` rejects after `tx.store.get(key)` has resolved, `idbReadKey` SHALL reject with that
transaction error without emitting any `unhandledRejection` event.

#### Scenario: Transaction aborts after get resolves in idbGet

- **WHEN** `tx.store.get(key)` resolves with a stored string and the `readonly` transaction then aborts so `tx.done` rejects
- **THEN** `idbGet(key)` returns `null`, `isIdbAvailable(key)` becomes `false` while other keys remain enabled, and zero `unhandledRejection` events fire

#### Scenario: Transaction aborts after get resolves in idbTryGet

- **WHEN** `tx.store.get(key)` resolves and `tx.done` then rejects on the first read attempt in `idbTryGet(key)`
- **THEN** `idbTryGet(key)` retries once, returning `{ status: "ok", value }` if the retry completes or `{ status: "failed" }` if the retry also aborts late, with zero `unhandledRejection` events

#### Scenario: Get rejects before tx.done settles

- **WHEN** `tx.store.get(key)` rejects and `tx.done` also rejects on transaction abort
- **THEN** `idbReadKey` rejects to its caller and zero `unhandledRejection` events fire

#### Scenario: Seeded read sequences with late transaction aborts

- **WHEN** deterministic seeded sequences interleave normal reads, early aborts, and late aborts where `get` resolves before `tx.done` rejects
- **THEN** zero `unhandledRejection` events fire, key isolation and retry exhaustion match the oracle, and committed `kv` state stays intact

Source: `lib/idb/db.ts` (`idbReadKey`, `idbGet`, `idbTryGet`), `lib/idb/db.test.ts`, `lib/idb/db.invariant.test.ts`.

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

## Clarifications

Dated 2 November 2026. This baseline was written unattended, so each open call carries a recommendation
and none has an owner answer yet.

- Should the JSON backup carry the grade log and streak? A guest moving device loses history and streak.
  Recommend: yes, as a schema version bump, grilled with #2218.
- Should the CSV link show an error? A failed request gives no message in the app. Recommend: yes, a small fix.
- Should the app's IndexedDB open time out, as the service worker's does? Recommend: look at it with #2236.
- Should the header comments be corrected (UTC in `app/api/export/route.ts:11`, derived keys in
  `lib/storage/userArchive.ts:19-22`, the seed fallback in `lib/backup/io.ts:12-14`, "every key" in
  `lib/storage/keys.ts:2`)? Recommend: yes, on the next change to each file.
- Should legacy-range evolution ids pass the id check? Recommend: decide with #2234, since the schema accepts them.
- Should reset and account deletion clear the offline download record while the files stay? Recommend: keep
  the record, since those files are not personal data and the record then matches what is stored.
- Should the Settings reset and delete failure messages be translated? Recommend: yes, with #2238.
- Should a storage banner for a non-quota failure say something other than "storage is full"? Recommend: yes,
  a small fix.
- Should a restored backup's settings reach the cloud for a signed-in user? Recommend: decide with #2218.
